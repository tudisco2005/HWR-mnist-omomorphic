const $ = (id) => document.getElementById(id);
const tela = $("tela");
const ctx = tela.getContext("2d");
const dim = (b) => (b >= 1e6 ? (b / 1e6).toFixed(1).replace(".", ",") + " MB" : Math.round(b / 1e3) + " kB");
const tempo = (ms) => (ms >= 1000 ? (ms / 1000).toFixed(1).replace(".", ",") + " s" : Math.round(ms) + " ms");

// ───────────── disegno ─────────────
let vuota = true;
let occupato = false;

function pulisciTela() {
  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, tela.width, tela.height);
  ctx.strokeStyle = "#fff";
  ctx.lineWidth = 20;
  ctx.lineCap = ctx.lineJoin = "round";
  vuota = true;
}

function punto(e) {
  const r = tela.getBoundingClientRect();
  return [(e.clientX - r.left) * (tela.width / r.width), (e.clientY - r.top) * (tela.height / r.height)];
}
let disegnando = false;
tela.addEventListener("pointerdown", (e) => {
  if (occupato) return;
  if (!vuota && $("v-pred").textContent !== "?") { pulisciTela(); azzera(); } // nuovo disegno dopo un risultato
  disegnando = true;
  vuota = false;
  tela.setPointerCapture(e.pointerId);
  const [x, y] = punto(e);
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo(x + 0.1, y);
  ctx.stroke();
  fase("disegna");
});
tela.addEventListener("pointermove", (e) => {
  if (!disegnando) return;
  const [x, y] = punto(e);
  ctx.lineTo(x, y);
  ctx.stroke();
});
["pointerup", "pointercancel"].forEach((ev) => tela.addEventListener(ev, () => (disegnando = false)));

// ───────────── modalità: cifrato / in chiaro ─────────────
let modo = "cifrato";
// Ogni elemento con data-chiaro ha un testo alternativo per la modalità in chiaro.
document.querySelectorAll("[data-chiaro]").forEach((el) => (el.dataset.cifrato = el.textContent));

function impostaModo(nuovo) {
  if (occupato || (nuovo !== "cifrato" && nuovo !== "chiaro")) return;
  modo = nuovo;
  try { localStorage.setItem("modalita", modo); } catch {}
  document.body.classList.toggle("modo-chiaro", modo === "chiaro");
  document.querySelectorAll(".modalita button").forEach((b) => b.setAttribute("aria-checked", b.dataset.modo === modo));
  document.querySelectorAll("[data-chiaro]").forEach((el) => (el.textContent = el.dataset[modo]));
  // il risultato precedente appartiene all'altra modalità: si riparte da capo
  window.ultimo = null;
  $("ispeziona").disabled = true;
  document.body.classList.remove("ispezionabile");
  azzera();
}
document.querySelectorAll(".modalita button").forEach((b) => (b.onclick = () => impostaModo(b.dataset.modo)));

// ───────────── modalità presentazione: un passo alla volta ─────────────
// Per chi presenta: la demo si ferma dopo ogni fase e aspetta → (o un telecomando).
// Gli eventi del backend vengono letti subito, quindi i tempi misurati restano veri.
let presentazione = false;
let attesaPasso = null; // risolve la promessa del passo corrente
let saltaAllaFine = false;

function impostaPresentazione(attiva) {
  if (occupato) return;
  presentazione = attiva;
  try { localStorage.setItem("presentazione", attiva ? "1" : ""); } catch {}
  $("presenta").setAttribute("aria-pressed", attiva);
  $("presenta").setAttribute("aria-checked", attiva);
  $("impostazioni").classList.toggle("presentazione", attiva); // pallino sull'ingranaggio
}
$("presenta").onclick = () => impostaPresentazione(!presentazione);

// In presentazione aspetta chi presenta; altrimenti prosegue subito.
function pausa() {
  if (!presentazione || saltaAllaFine) return;
  // durante la pausa niente pulsazioni né messaggi: la fase è conclusa
  document.querySelectorAll("#stepper li.attesa").forEach((li) => li.classList.remove("attesa"));
  stato("");
  return new Promise((risolvi) => (attesaPasso = risolvi));
}
function avanti() {
  const r = attesaPasso;
  attesaPasso = null;
  if (r) r();
}

// Legge tutto lo stream in sottofondo e lo restituisce come iteratore:
// così il backend non resta in attesa mentre la presentazione è ferma su un passo.
function inCoda(sorgente) {
  const buf = [];
  let sveglia = null, finito = false, errore = null;
  (async () => {
    try { for await (const ev of sorgente) { buf.push(ev); sveglia?.(); } }
    catch (e) { errore = e; }
    finito = true;
    sveglia?.();
  })();
  return (async function* () {
    for (;;) {
      if (buf.length) { yield buf.shift(); continue; }
      if (errore) throw errore;
      if (finito) return;
      await new Promise((r) => (sveglia = r));
      sveglia = null;
    }
  })();
}

// ───────────── tema chiaro (proiettore) / scuro ─────────────
function impostaTema(luce) {
  if (luce) document.documentElement.dataset.tema = "luce";
  else delete document.documentElement.dataset.tema;
  try { localStorage.setItem("tema", luce ? "luce" : ""); } catch {}
  $("tema").setAttribute("aria-pressed", luce);
  $("tema").setAttribute("aria-checked", luce);
}
const temaLuce = () => document.documentElement.dataset.tema === "luce";
$("tema").onclick = () => impostaTema(!temaLuce());

// ───────────── menu impostazioni (ingranaggio) ─────────────
const menuAperto = () => !$("menu-impostazioni").hidden;
function apriMenu(apri) {
  $("menu-impostazioni").hidden = !apri;
  $("impostazioni").setAttribute("aria-expanded", apri);
  // durante un riconoscimento la modalità presentazione non si può cambiare
  $("presenta").disabled = occupato;
  if (apri) $("presenta").focus({ preventScroll: true });
}
$("impostazioni").onclick = (e) => { e.stopPropagation(); apriMenu(!menuAperto()); };
$("menu-impostazioni").onclick = (e) => e.stopPropagation();
document.addEventListener("click", () => { if (menuAperto()) apriMenu(false); }); // clic fuori: chiude

// ───────────── pacchetto che viaggia lungo la freccia ─────────────
const ICONA_CHIUSO = '<svg viewBox="0 0 24 24"><rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg>';
const ICONA_APERTO = '<svg viewBox="0 0 24 24"><rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 7.5-2"/></svg>';
function viaggia(pacchetto, cifrato) {
  const c = document.createElement("span");
  c.className = "viaggio " + (pacchetto.classList.contains("ritorno") ? "sx" : "dx");
  c.innerHTML = cifrato ? ICONA_CHIUSO : ICONA_APERTO; // lucchetto aperto: in chiaro chiunque legge
  pacchetto.append(c);
  c.addEventListener("animationend", () => c.remove());
}

// ───────────── batteria dei livelli CKKS ─────────────
// Una tacca per ogni primo del modulo: ogni moltiplicazione (con rescale) ne consuma uno.
function livelli(n, prima = null) {
  [...$("tacche").children].forEach((t, k) => {
    t.classList.toggle("spesa", k >= n);
    t.classList.toggle("appena", prima != null && k >= n && k < prima); // spente da questo strato
  });
  $("v-livelli").textContent = n;
}
let livelloAttuale = 7;

// ───────────── stato dell'interfaccia ─────────────
const FASI = ["disegna", "cifra", "invia", "calcola", "restituisce", "decifra"];

function fase(nome, inAttesa = false) {
  const k = FASI.indexOf(nome);
  document.querySelectorAll("#stepper li").forEach((li, i) => {
    li.classList.toggle("fatta", i < k);
    li.classList.toggle("attiva", i === k);
    li.classList.toggle("attesa", i === k && inAttesa);
  });
}

function pixel(canvas, valori) {
  const c = canvas.getContext("2d");
  const img = c.createImageData(canvas.width, canvas.height);
  valori.forEach((v, i) => img.data.set([v, v, v, 255], i * 4));
  c.putImageData(img, 0, 0);
}

function barre(punteggi = null, migliore = -1) {
  const min = punteggi ? Math.min(...punteggi) : 0;
  const max = punteggi ? Math.max(...punteggi) : 1;
  $("barre").innerHTML = Array.from({ length: 10 }, (_, i) => {
    const h = punteggi ? 2 + ((punteggi[i] - min) / (max - min || 1)) * 98 : 2;
    const titolo = punteggi ? ` title="punteggio ${punteggi[i].toFixed(2)}"` : "";
    return `<div class="barra${i === migliore ? " max" : ""}"${titolo}><i style="height:${h}%"></i><span>${i}</span></div>`;
  }).join("");
}

let timerStato;
function stato(testo, durata = 0) {
  $("stato").textContent = testo;
  $("stato").classList.toggle("visibile", !!testo);
  clearTimeout(timerStato);
  if (durata) timerStato = setTimeout(() => $("stato").classList.remove("visibile"), durata);
}

function azzera() {
  fase("disegna"); // il primo passo da fare è sempre disegnare
  ["p-ct", "p-ris"].forEach((id) => $(id).classList.remove("visto"));
  $("v-rete").textContent = "";
  $("v-rete").className = "verifica-rete";
  $("v-ct").textContent = $("v-ris").textContent = "–";
  [$("anteprima"), $("rumore"), $("ris-rumore")].forEach((c) => c.getContext("2d").clearRect(0, 0, c.width, c.height));
  document.querySelectorAll("#pipeline li").forEach((li) => {
    li.classList.remove("lavora", "fatto");
    li.querySelector("i").textContent = "";
  });
  $("v-pred").textContent = "?";
  $("v-pred").classList.add("vuoto");
  $("fase-rumore").textContent = "";
  livelli((livelloAttuale = 7));
  $("s-pred").textContent = "?";
  $("s-cifra").classList.add("ignota");
  $("v-verifica").innerHTML = "&nbsp;";
  barre();
}

// ───────────── azioni ─────────────
function cancella() {
  if (occupato) return;
  pulisciTela();
  azzera();
}

async function esempio() {
  if (occupato) return;
  const d = await (await fetch("/api/esempio")).json();
  const piccola = document.createElement("canvas");
  piccola.width = piccola.height = 28;
  pixel(piccola, d.pixel);
  pulisciTela();
  ctx.imageSmoothingEnabled = true;
  ctx.drawImage(piccola, 0, 0, tela.width, tela.height);
  vuota = false;
  azzera();
  stato(`Immagine del test set MNIST (etichetta: ${d.etichetta})`, 2500);
}

// Il backend risponde in streaming: un evento JSON per riga, nell'ordine in cui
// le fasi avvengono davvero. L'interfaccia avanza solo quando arriva un evento.
async function* eventi(risposta) {
  const lettore = risposta.body.getReader();
  const decodifica = new TextDecoder();
  let resto = "";
  for (;;) {
    const { value, done } = await lettore.read();
    if (done) break;
    resto += decodifica.decode(value, { stream: true });
    const righe = resto.split("\n");
    resto = righe.pop();
    for (const r of righe) if (r.trim()) yield JSON.parse(r);
  }
  if (resto.trim()) yield JSON.parse(resto);
}

async function riconosci() {
  if (occupato) return;
  if (vuota) return stato("Disegna prima una cifra", 2000);
  occupato = true;
  document.querySelectorAll("main button, .modalita button").forEach((b) => (b.disabled = true));
  azzera();
  const chiaro = modo === "chiaro";
  const voci = [...document.querySelectorAll("#pipeline li")];

  try {
    const r = await fetch("/api/riconosci", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ immagine: (window.ultimoDisegno = tela.toDataURL("image/png")), modalita: modo }),
    });
    if (!r.ok) throw new Error(r.statusText);

    let d = null;
    saltaAllaFine = false;
    // in presentazione lo stream si legge tutto in sottofondo e si applica un passo alla volta
    const sorgente = presentazione ? inCoda(eventi(r)) : eventi(r);
    for await (const ev of sorgente) {
      switch (ev.evento) {
        case "cifra": // il client prepara l'immagine e la cifra
          fase("cifra", true);
          stato(chiaro ? "Il client prepara l'immagine (nessuna cifratura)…" : "Il client prepara e cifra l'immagine…");
          break;
        case "cifrato":
          pixel($("anteprima"), ev.pixel);
          fase("cifra");
          await pausa();
          break;
        case "invia": // il ciphertext parte verso il server
          fase("invia", true);
          stato(chiaro ? "Invio dell'immagine in chiaro al server…" : "Invio dell'immagine cifrata al server…");
          $("v-ct").textContent = dim(ev.byte);
          $("p-ct").classList.add("visto");
          viaggia($("p-ct"), !chiaro);
          await pausa();
          break;
        case "calcola": // il server ha ricevuto tutto il corpo e inizia a calcolare
          fase("calcola", true);
          stato(chiaro ? "Il server calcola sull'immagine in chiaro…" : "Il server calcola sul ciphertext…");
          pixel($("rumore"), ultimoRumore);
          $("fase-rumore").textContent = chiaro ? "" : "ricevuto";
          voci[0].classList.add("lavora");
          await pausa();
          break;
        case "ingresso": // il server ha deserializzato il ciphertext: livelli di partenza
          livelli((livelloAttuale = ev.livello));
          break;
        case "strato": { // il server ha finito uno strato
          voci[ev.indice].classList.replace("lavora", "fatto");
          voci[ev.indice].querySelector("i").textContent = tempo(ev.millisecondi);
          if (ev.livello != null) { livelli(ev.livello, livelloAttuale); livelloAttuale = ev.livello; }
          if (ev.rumore) { // i byte del ciphertext dopo questo strato: diversi, ma sempre rumore
            pixel($("rumore"), ev.rumore);
            $("fase-rumore").textContent = "dopo " + ev.nome;
          }
          await pausa();
          if (voci[ev.indice + 1]) voci[ev.indice + 1].classList.add("lavora"); // dopo la pausa, non durante
          break;
        }
        case "restituisce": // i punteggi cifrati tornano al client
          fase("restituisce", true);
          stato(chiaro ? "I punteggi tornano al client…" : "I punteggi cifrati tornano al client…");
          $("v-ris").textContent = dim(ev.byte);
          $("p-ris").classList.add("visto");
          viaggia($("p-ris"), !chiaro);
          pixel($("ris-rumore"), ev.rumore);
          await pausa();
          break;
        case "decifra": // il client decifra con la chiave segreta
          fase("decifra", true);
          stato(chiaro ? "Il client legge i punteggi…" : "Il client decifra i punteggi…");
          break;
        case "risultato":
          d = ev.dati;
          break;
        case "errore":
          throw new Error(ev.messaggio);
      }
      if (ev.evento === "cifrato") ultimoRumore = ev.rumore;
    }
    if (!d) throw new Error("risposta incompleta");

    fase("decifra");
    stato("");
    window.ultimo = d;
    mostraRisultato(d);
    await pausa();
    await verificaPacchetti(d);
    $("ispeziona").disabled = false;
    document.body.classList.add("ispezionabile");
  } catch (err) {
    azzera();
    stato("Errore: " + err.message, 4000);
  } finally {
    attesaPasso = null;
    occupato = false;
    document.querySelectorAll("main button, .modalita button").forEach((b) => (b.disabled = false));
    $("ispeziona").disabled = !window.ultimo;
  }
}
let ultimoRumore = [];

// Risultato finale, sul client: cifra riconosciuta, punteggi e verifica.
function mostraRisultato(d) {
  barre(d.client.punteggi, d.client.predizione);
  $("v-pred").textContent = d.client.predizione;
  $("v-pred").classList.remove("vuoto");
  const v = d.verifica;
  if (d.modalita === "chiaro") {
    $("s-pred").textContent = d.client.predizione; // in chiaro anche il server conosce la risposta
    $("s-cifra").classList.remove("ignota");
    $("v-verifica").textContent =
      `Inferenza in chiaro · calcolo sul server ${tempo(d.server.ms_totale)}` +
      ` · andata e ritorno ${tempo(d.canale.ms_rete)}`;
    return;
  }
  $("v-verifica").textContent =
    `Modello in chiaro: ${v.predizione_chiaro}` +
    (v.predizione_chiaro === d.client.predizione ? " (stessa cifra)" : " (cifra diversa)") +
    ` · scarto massimo ${v.errore_max.toFixed(4).replace(".", ",")}` +
    ` · calcolo cifrato ${tempo(d.server.ms_totale)}`;
}

// Esito della verifica dei pacchetti, sotto le frecce della rete.
async function verificaPacchetti(d) {
  const el = $("v-rete");
  try {
    const R = await (await fetch("/api/rete")).json();
    const v = window.verificaRete(R, d.canale.giro);
    el.className = "verifica-rete " + (v.ok ? "ok" : "ko");
    el.textContent = v.ok
      ? `✓ immagine assente nei ${v.rete.length} pacchetti trasmessi`
      : v.trovatoIn.length
        ? `! immagine trovata in ${v.trovatoIn.length} pacchetti su ${v.rete.length}`
        : "! verifica dei pacchetti non superata";
  } catch {
    el.textContent = "";
  }
}

// ───────────── ispezione: ogni elemento apre la fase corrispondente ─────────────
function ispeziona(fase) {
  if (!window.ultimo || occupato) return;
  window.apriIspettore(fase);
}
const COLLEGAMENTI = [
  ["#stepper li[data-fase=disegna]", "prep"],
  ["#stepper li[data-fase=cifra]", "im2col"],
  ["#stepper li[data-fase=invia]", "rete"],
  ["#stepper li[data-fase=calcola]", "conv"],
  ["#stepper li[data-fase=restituisce]", "rete"],
  ["#stepper li[data-fase=decifra]", "dec"],
  ["#anteprima", "prep"],
  ["#rumore", "cifra"],
  ["#p-ct", "rete"],
  ["#p-ris", "rete"],
  ["#v-rete", "rete"],
  ["#esito", "dec"],
  ["#ris-rumore", "fc2"],
];
COLLEGAMENTI.forEach(([sel, fase]) => document.querySelectorAll(sel).forEach((el) => {
  el.classList.add("cliccabile");
  el.addEventListener("click", () => ispeziona(fase));
}));
["conv", "q1", "fc1", "q2", "fc2"].forEach((fase, i) => {
  const li = document.querySelectorAll("#pipeline li")[i];
  li.classList.add("cliccabile");
  li.addEventListener("click", () => ispeziona(fase));
});
$("ispeziona").onclick = () => ispeziona("prep");
$("riconosci").onclick = riconosci;
$("esempio").onclick = esempio;
$("cancella").onclick = cancella;
document.addEventListener("keydown", (e) => {
  if (e.target.tagName === "INPUT" || document.body.classList.contains("ispeziona")) return;
  // menu impostazioni aperto: Esc lo chiude (senza cancellare il disegno)
  if (menuAperto() && e.key === "Escape") { apriMenu(false); $("impostazioni").focus(); return; }
  // Invio/Spazio su una voce del menu: attivano la voce, non "Riconosci"
  if (e.target.closest?.(".menu-impostazioni") && ["Enter", " "].includes(e.key)) return;
  // presentazione in corso: → Spazio PagGiù Invio vanno avanti (anche dai telecomandi), Esc salta alla fine
  if (occupato && presentazione) {
    if (["ArrowRight", "ArrowDown", " ", "PageDown", "Enter"].includes(e.key)) { e.preventDefault(); avanti(); }
    else if (e.key === "Escape") { saltaAllaFine = true; avanti(); }
    return;
  }
  if (e.key.toLowerCase() === "p") return impostaPresentazione(!presentazione);
  if (e.key.toLowerCase() === "t") return impostaTema(!temaLuce());
  if (e.key.toLowerCase() === "i") return ispeziona("prep");
  if (e.key === "Enter") { e.preventDefault(); riconosci(); }
  else if (e.key.toLowerCase() === "e") esempio();
  else if (["Delete", "Backspace", "Escape"].includes(e.key)) cancella();
});

pulisciTela();
let salvato = null;
try { salvato = localStorage.getItem("modalita"); } catch {}
impostaModo(salvato || "cifrato");
let salvataPresentazione = false;
try { salvataPresentazione = !!localStorage.getItem("presentazione"); } catch {}
impostaPresentazione(salvataPresentazione);
let salvatoTema = "";
try { salvatoTema = localStorage.getItem("tema") || ""; } catch {}
impostaTema(salvatoTema === "luce");
