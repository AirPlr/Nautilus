//! Ricerca e verifica del server Nautilus nella rete locale.
//!
//! Ricerca: si manda «NAUTILUS-CERCA 1» in broadcast UDP sulla porta 4781 (porta del server + 1) a ogni rete
//! del PC; ogni Nautilus aperto alla rete risponde con `{ servizio, versione, porta, azienda }`
//! (server/lib/rete.js). Verifica: `GET /api/stato` all'indirizzo scritto a mano.

use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use std::net::{IpAddr, Ipv4Addr, SocketAddr, UdpSocket};
use std::time::{Duration, Instant};

pub const PORTA: u16 = 4780;
pub const PORTA_RICERCA: u16 = 4781;
const DOMANDA: &[u8] = b"NAUTILUS-CERCA 1";

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct Server {
    pub url: String,
    pub azienda: String,
    pub versione: String,
}

#[derive(Deserialize)]
struct Risposta {
    servizio: String,
    versione: String,
    porta: u16,
    #[serde(default)]
    azienda: String,
}

/// Indirizzi di broadcast delle reti IPv4 del PC, più il broadcast generale e questo stesso computer.
fn destinazioni() -> Vec<Ipv4Addr> {
    let mut out = vec![Ipv4Addr::BROADCAST, Ipv4Addr::LOCALHOST];
    if let Ok(interfacce) = if_addrs::get_if_addrs() {
        for i in interfacce {
            if let if_addrs::IfAddr::V4(v4) = i.addr {
                if v4.ip.is_loopback() {
                    continue;
                }
                let b = v4.broadcast.unwrap_or_else(|| {
                    let ip = u32::from(v4.ip);
                    let mask = u32::from(v4.netmask);
                    Ipv4Addr::from(ip | !mask)
                });
                if !out.contains(&b) {
                    out.push(b);
                }
            }
        }
    }
    out
}

/// Interpreta una risposta alla ricerca (pubblica per i test).
pub fn leggi_risposta(dati: &[u8], da: IpAddr) -> Option<Server> {
    let r: Risposta = serde_json::from_slice(dati).ok()?;
    if r.servizio != "nautilus" || r.porta == 0 {
        return None;
    }
    let host = match da {
        IpAddr::V4(v4) => v4.to_string(),
        IpAddr::V6(v6) => format!("[{v6}]"),
    };
    Some(Server { url: format!("http://{host}:{}", r.porta), azienda: r.azienda, versione: r.versione })
}

/// Cerca i server per `attesa` (di solito un paio di secondi). Errori di rete = nessun server trovato.
pub fn cerca(attesa: Duration) -> Vec<Server> {
    let Ok(s) = UdpSocket::bind((Ipv4Addr::UNSPECIFIED, 0)) else { return vec![] };
    let _ = s.set_broadcast(true);
    let _ = s.set_read_timeout(Some(Duration::from_millis(150)));
    let mut trovati: BTreeMap<String, Server> = BTreeMap::new();
    let inizio = Instant::now();
    let mut giro = 0;
    while inizio.elapsed() < attesa {
        // La domanda parte tre volte (inizio, 0,6 s, 1,2 s): l'UDP può perdere un pacchetto.
        if giro % 4 == 0 && giro < 12 {
            for d in destinazioni() {
                let _ = s.send_to(DOMANDA, SocketAddr::from((d, PORTA_RICERCA)));
            }
        }
        giro += 1;
        let mut buf = [0u8; 1024];
        if let Ok((n, da)) = s.recv_from(&mut buf) {
            if let Some(srv) = leggi_risposta(&buf[..n], da.ip()) {
                trovati.entry(srv.url.clone()).or_insert(srv);
            }
        }
    }
    // Lo stesso server raggiunto anche come 127.0.0.1: si tiene l'indirizzo di rete, utile anche agli altri PC.
    let mut lista: Vec<Server> = trovati.into_values().collect();
    if lista.len() > 1 {
        lista.retain(|s| !s.url.starts_with("http://127.0.0.1:"));
    }
    lista
}

/// Da quello che scrive l'utente («192.168.1.20», «nas:4780», «http://ufficio.local») all'indirizzo completo.
pub fn normalizza(indirizzo: &str) -> Result<String, String> {
    let t = indirizzo.trim().trim_end_matches('/');
    if t.is_empty() {
        return Err("Scrivi l'indirizzo del computer dove gira Nautilus".into());
    }
    let con_schema = if t.contains("://") { t.to_string() } else { format!("http://{t}") };
    let mut u = url::Url::parse(&con_schema).map_err(|_| format!("Indirizzo non valido: {t}"))?;
    if !matches!(u.scheme(), "http" | "https") || u.host_str().is_none() {
        return Err(format!("Indirizzo non valido: {t}"));
    }
    if u.port().is_none() && u.scheme() == "http" {
        let _ = u.set_port(Some(PORTA));
    }
    // Solo l'origine: Nautilus si apre sempre dalla sua pagina principale.
    Ok(u.origin().ascii_serialization())
}

#[derive(Deserialize)]
struct Stato {
    versione: String,
    #[serde(default)]
    azienda: String,
}

/// Controlla che all'indirizzo risponda davvero Nautilus.
pub fn verifica(indirizzo: &str) -> Result<Server, String> {
    let url = normalizza(indirizzo)?;
    let agente = ureq::AgentBuilder::new().timeout(Duration::from_secs(4)).redirects(0).build();
    let r = agente.get(&format!("{url}/api/stato")).call().map_err(|e| match e {
        ureq::Error::Status(c, _) => format!("A {url} risponde un altro programma (errore {c}), non Nautilus"),
        ureq::Error::Transport(_) => format!(
            "Nessuna risposta da {url}. Il computer con Nautilus è acceso? Nautilus è aperto alla rete (NAUTILUS_HOST=0.0.0.0)? Il firewall lascia passare la porta?"
        ),
    })?;
    let s: Stato = r.into_json().map_err(|_| format!("A {url} risponde un altro programma, non Nautilus"))?;
    Ok(Server { url, azienda: s.azienda, versione: s.versione })
}

#[cfg(test)]
mod test {
    use super::*;

    #[test]
    fn indirizzi_scritti_a_mano() {
        assert_eq!(normalizza("192.168.1.20").unwrap(), "http://192.168.1.20:4780");
        assert_eq!(normalizza(" nas:5000/ ").unwrap(), "http://nas:5000");
        assert_eq!(normalizza("http://ufficio.local/#/clienti").unwrap(), "http://ufficio.local:4780");
        assert_eq!(normalizza("https://nautilus.studio.it").unwrap(), "https://nautilus.studio.it");
        assert!(normalizza("").is_err());
        assert!(normalizza("ftp://x").is_err());
    }

    #[test]
    fn verifica_con_errori_chiari() {
        // Porta chiusa: nessuna risposta.
        let e = verifica("127.0.0.1:1").unwrap_err();
        assert!(e.contains("Nessuna risposta da http://127.0.0.1:1"), "{e}");
        // Un server che non è Nautilus.
        let l = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let porta = l.local_addr().unwrap().port();
        std::thread::spawn(move || {
            use std::io::{Read, Write};
            if let Ok((mut c, _)) = l.accept() {
                let mut b = [0u8; 512];
                let _ = c.read(&mut b);
                let _ = c.write_all(b"HTTP/1.1 200 OK\r\ncontent-type: text/html\r\ncontent-length: 5\r\n\r\nciao!");
            }
        });
        let e = verifica(&format!("127.0.0.1:{porta}")).unwrap_err();
        assert!(e.contains("un altro programma"), "{e}");
    }

    #[test]
    fn risposta_alla_ricerca() {
        let ip: IpAddr = "192.168.1.20".parse().unwrap();
        let s = leggi_risposta(br#"{"servizio":"nautilus","versione":"1.0.0","porta":4780,"azienda":"Acqua Viva"}"#, ip).unwrap();
        assert_eq!(s, Server { url: "http://192.168.1.20:4780".into(), azienda: "Acqua Viva".into(), versione: "1.0.0".into() });
        assert!(leggi_risposta(br#"{"servizio":"altro","versione":"1","porta":1}"#, ip).is_none());
        assert!(leggi_risposta(b"rumore", ip).is_none());
    }
}

#[cfg(test)]
mod dal_vivo {
    /// `cargo test -- --ignored --nocapture` con un Nautilus acceso in rete (NAUTILUS_HOST=0.0.0.0).
    #[test]
    #[ignore]
    fn trova_e_verifica_il_server_acceso() {
        let trovati = super::cerca(std::time::Duration::from_millis(1800));
        println!("trovati: {trovati:?}");
        assert!(!trovati.is_empty(), "nessun Nautilus in rete");
        let s = super::verifica(&trovati[0].url).unwrap();
        println!("verificato: {s:?}");
        assert_eq!(s.url, trovati[0].url);
    }
}
