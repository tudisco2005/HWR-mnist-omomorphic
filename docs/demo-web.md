# Demo web

[← Indice](../README.md)

La demo è pensata per una presentazione: la vista principale sta in una sola
schermata 16:9 senza scroll (verificata a 1024×768, 1366×768 e 1920×1080), con
tema scuro e testo che scala con la larghezza dello schermo.

Avvio: `python app.py`, poi http://127.0.0.1:5000.

## La vista principale

| zona | cosa mostra |
|---|---|
| **Client** (sinistra) | area di disegno; pulsanti Riconosci, Esempio, Cancella, Ispeziona; l'immagine 28×28 "come la vede il client"; la cifra riconosciuta con le barre dei 10 punteggi; una riga di verifica (stessa cifra del modello in chiaro, scarto massimo, tempo del calcolo cifrato) |
| **Rete** (centro) | le frecce con le dimensioni reali dei messaggi; a fine riconoscimento l'esito della verifica dei pacchetti ("immagine assente nei 2 pacchetti trasmessi") |
| **Server** (destra) | i byte del ciphertext ricevuto disegnati come pixel ("solo rumore"); la pipeline conv → x² → fc1 → x² → fc2 con il tempo di ogni strato; i 10 punteggi restituiti come li vede il server, con un "?" |

## La barra dei passi

Disegna → Cifra → Invia → Calcolo cifrato → Restituisce → Decifra.

La barra **avanza solo con gli eventi reali**: il backend risponde in streaming,
una riga JSON per fase, e ogni strato della pipeline si illumina quando il server
lo finisce davvero. Non ci sono timer né animazioni ripetute. Esempio misurato:

| momento | passo attivo | cosa è successo |
|---|---|---|
| 0 s | Disegna | pagina aperta |
| +0,03 s | Cifra | il client prepara e cifra l'immagine |
| +0,13 s | Invia | il ciphertext parte verso il server |
| +0,17 s | Calcolo cifrato | il server ha ricevuto tutti i byte |
| +0,95 s | conv ✓ | |
| +4,2 s | fc1 ✓ | lo strato più lento, ~3,2 s |
| +4,5 s | fc2 ✓ | |
| +4,55 s | Restituisce → Decifra | punteggi tornati e decifrati |

All'apertura e dopo Cancella è attivo **Disegna**.

## Elementi animati

| elemento | cosa mostra |
|---|---|
| **Pacchetto in viaggio** | a "Invia" e "Restituisce" un blocco scorre lungo la freccia: lucchetto chiuso in modalità cifrata, aperto in chiaro |
| **Rumore per strato** | il quadrato "solo rumore" del server si aggiorna dopo ogni strato con 784 byte reali del ciphertext intermedio; l'etichetta in alto a sinistra dice a quale passo appartengono ("ricevuto", "dopo conv", …) |
| **Livelli CKKS** | sotto la pipeline, 7 tacche: una per ogni primo della catena del modulo. A ogni strato si spengono quelle consumate (conv 2, poi una per x², fc1, x², fc2), fino a 1. Nascosta in modalità in chiaro |

Livello e byte dei ciphertext intermedi sono dati che il server vede comunque:
mostrarli non richiede di decifrare nulla.

## Impostazioni

L'ingranaggio in alto a destra apre un menu con due interruttori: **Modalità
presentazione** e **Tema chiaro**. Si chiude con un clic fuori o con `Esc`. Quando
la modalità presentazione è attiva, sull'ingranaggio compare un pallino, così si
vede anche a menu chiuso. Durante un riconoscimento la modalità presentazione non
si può cambiare.

## Tema chiaro

L'interruttore **Tema chiaro** nel menu impostazioni (o il tasto `T`) passa al tema chiaro, pensato per i
proiettori in aule illuminate, dove i temi scuri si slavano. Disegno, anteprime e
rumore restano su fondo nero, perché sono immagini di dati. La scelta viene
ricordata dal browser e vale anche per l'ispettore.

## Modalità presentazione

L'interruttore **Modalità presentazione** nel menu impostazioni (o il tasto `P`) fa fermare la demo dopo ogni fase,
così chi presenta può spiegarla prima di andare avanti. Non compare nessun testo
aggiuntivo: la pagina resta quella normale. Le pause sono 10: preparazione e
cifratura, invio, ricezione sul server, i 5 strati (con il tempo reale di
ciascuno), ritorno dei punteggi e decifratura; l'ultimo passo mostra la verifica
dei pacchetti. Durante una pausa lo stepper smette di pulsare.

| tasto | azione |
|---|---|
| `→`, `Spazio`, `PagGiù`, `Invio` | passo successivo (funziona anche con i telecomandi da presentazione) |
| `Esc` | salta alla fine |

Lo stream di eventi viene letto tutto in sottofondo: le pause non rallentano il
calcolo e i tempi mostrati sono quelli misurati davvero. La scelta viene ricordata
dal browser.

## Preprocessing come MNIST

Il disegno viene trasformato nello stesso formato delle immagini di training:
ritaglio dei pixel accesi, riduzione a 20 px sul lato lungo, inserimento in una
griglia 28×28 e centratura sul baricentro. Senza questo passaggio la rete
vedrebbe cifre con proporzioni e posizioni diverse da quelle che ha imparato.

## Tasti e interazioni

| tasto | azione |
|---|---|
| `Invio` | riconosci |
| `E` | carica una cifra a caso dal test set MNIST (utile se il disegno dal vivo non viene bene) |
| `I` | apri l'[ispettore](ispettore.md) |
| `P` | attiva o disattiva la modalità presentazione |
| `T` | tema chiaro / scuro |
| `Canc`, `Backspace`, `Esc` | cancella |

Dopo un riconoscimento ogni elemento della pagina è cliccabile e apre la fase
corrispondente dell'ispettore (stepper, immagini, pacchetti, strati, risultato).

## File

| file | contenuto |
|---|---|
| `static/index.html` | struttura della pagina e dell'ispettore |
| `static/style.css` | tema scuro della vista principale |
| `static/app.js` | disegno, lettura dello stream di eventi, barra dei passi |
| `static/ispettore.js`, `static/ispettore.css` | l'ispettore e il pop-up dei pacchetti |

I font (Inter, JetBrains Mono) vengono da Google Fonts; senza connessione la
pagina usa Segoe UI e resta leggibile.
