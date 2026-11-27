# Riconoscere cifre scritte a mano senza guardarle

**Relazione di progetto: inferenza di una rete neurale su immagini cifrate con lo schema omomorfico CKKS**

## 1. Il punto di partenza: un classificatore MNIST

![classic mnist](docs/img/image.png)
*Risultato del classificatore su un'immagine di test usando un architettura standard*

Sono partito da un classico esercizio di intelligenza artificiale sui classificatori:
addestrare una rete neurale convoluzionale a riconoscere le cifre scritte a mano del
dataset **MNIST**. Il dataset contiene immagini 28×28 in scala di grigi, già divise in
due parti: 60.000 per l'addestramento e 10.000 per il test. Ho addestrato il modello
in chiaro sulla prima parte e ne ho misurato l'accuratezza sulla seconda, che la rete
non vede mai durante l'addestramento.

Prima di entrare nella rete ogni immagine viene normalizzata: i pixel sono portati
nell'intervallo [0, 1] e poi trasformati con `(x − 0,1307) / 0,3081`, cioè media e
deviazione standard di MNIST. La stessa funzione (`normalizza()` in `dati_mnist.py`)
è usata nel training, nella valutazione e nella demo, così la rete riceve sempre dati
nello stesso formato.

## 2. La struttura del modello

Il modello finale è volutamente piccolo (`ReteCifrabile` in `modello.py`) cosi da ridurre il numero di operazioni necessarie:

![La rete ReteCifrabile mentre riconosce un 8: immagine in ingresso, le 4 mappe della convoluzione, i 64 neuroni di fc1 e le 10 uscite](docs/img/modello.svg)

*La rete mentre riconosce un 8 del test set, con i pesi reali di `modello.pt`. A
sinistra l'immagine in ingresso: il riquadro verde è una delle 64 finestre 7×7, e le
frecce mostrano il valore che produce in ciascuna delle 4 mappe della convoluzione.
Le linee sono i contributi più forti (peso × attivazione) verso fc1 e verso le
uscite: verdi se spingono verso una cifra, rosa se la allontanano.*  
  
### Struttura Effettiva

| strato | uscita | parametri |
|---|---|---:|
| Convoluzione 7×7, passo 3, 4 canali | 4 × 8 × 8 = 256 | 200 |
| Attivazione x² | 256 | – |
| Densa fc1 | 64 | 16.448 |
| Attivazione x² | 64 | – |
| Densa fc2 | 10 | 650 |
| **Totale** | | **17.298** |

Le scelte fatte:

- **Una sola convoluzione, con passo 3.** I 4 filtri 7×7 scorrono sull'immagine
  spostandosi di 3 pixel alla volta, quindi guardano 8 × 8 = 64 finestre. Il passo
  ampio riduce già la dimensione e sostituisce il pooling, che in una rete cifrata non
  si può usare (sezione 5).
- **x² al posto della ReLU.** La funzione di attivazione abituale, la ReLU, non è un polinomio e CKKS non la sa calcolare, quindi è stata sostituita con x² (sezione 5.2).
- **Poca profondità.** In una rete normale aggiungere strati costa poco; con la
  crittografia omomorfica ogni moltiplicazione ha un costo preciso (sezione 6), quindi
  la rete è la più piccola che dà buoni risultati.

Il training usa Adam (learning rate 0,001), cross-entropy, batch da 64 e 10 epoche,
con seed fisso per avere risultati riproducibili. Dura circa un minuto su CPU.

## 3. Nascondere l'input al server

Dopo aver verificato che l'affidabilità del modello fosse abbastanza elevata, ho
voluto provare a **nascondere al server l'input**, cioè la cifra disegnata. 
Lo scenario è quello del *Machine Learning as a Service*: un server possiede il modello e
offre il riconoscimento come servizio, ma l'utente non vuole fargli vedere i propri
dati.

Cifrare l'immagine solo durante il trasporto (come fa HTTPS) non basta, perché il
server dovrebbe comunque decifrarla per elaborarla. Serve invece la **crittografia
omomorfica**, che permette di fare calcoli direttamente sui dati cifrati. 
Ho usato lo schema **CKKS**, ideato per operare su numeri reali e complessi, tramite la libreria
[TenSEAL](https://github.com/OpenMined/TenSEAL).

Il sistema è diviso in due processi che comunicano solo via HTTP:

```mermaid
flowchart LR
    B["Browser<br/>Demo WEB <br/> ispettore"]
    C["Client · app.py :5000<br/><b>chiave segreta</b><br/>cifra e decifra"]
    S["Server · server_fhe.py :5001<br/><b>modello</b><br/>calcola sul ciphertext"]
    B -- "disegno (stesso computer)" --> C
    C -- "fasi in tempo reale" --> B
    C -. "contesto pubblico, 326 MB, una volta" .-> S
    C -- "immagine cifrata, 1,45 MB" --> S
    S -- "punteggi cifrati" --> C
```

Il **client** genera le chiavi, cifra l'immagine e decifra il risultato: è l'unico ad
avere la chiave segreta. Il **server** possiede il modello, esegue tutta la rete
sull'immagine cifrata e restituisce i 10 punteggi ancora cifrati. Non vede né
l'immagine né la cifra riconosciuta.

## 4. Cos'è CKKS e come funziona

CKKS (dalle iniziali di Cheon, Kim, Kim e Song, 2017) è uno schema di crittografia
omomorfica **approssimata**. L'idea si può riassumere in quattro passi.

**1. Codifica: da array a polinomio.** CKKS non cifra un numero alla volta, ma un
intero array di numeri reali, i cui elementi si chiamano **slot**. Con i parametri
usati qui un ciphertext contiene 8192 slot. L'array viene trasformato in un
polinomio a coefficienti interi: per non perdere i decimali, i valori vengono prima
moltiplicati per una **scala** grande (2⁴⁰) e arrotondati.

**2. Cifratura: aggiungere rumore.** Il polinomio viene nascosto mescolandolo con la
chiave pubblica e con un piccolo **rumore** casuale. La sicurezza si basa sul problema
*Ring Learning With Errors*: senza la chiave segreta, distinguere il messaggio dal
rumore è considerato computazionalmente impossibile. Il risultato è una coppia di
polinomi enormi, il ciphertext, che pesa circa 1,45 MB.

**3. Calcolo sul cifrato.** Sui ciphertext si possono fare solo tre operazioni, sempre
su tutti gli slot insieme:

| operazione | effetto sugli slot |
|---|---|
| somma | `[a₁, a₂, …] + [b₁, b₂, …] = [a₁+b₁, a₂+b₂, …]` |
| moltiplicazione | `[a₁, a₂, …] · [b₁, b₂, …] = [a₁·b₁, a₂·b₂, …]` (elemento per elemento) |
| rotazione | `[a₁, a₂, a₃, …] → [a₂, a₃, …, a₁]` |

Un ciphertext si può sommare o moltiplicare sia con un altro ciphertext sia con valori
in chiaro, come i pesi del modello. Sommando i prodotti con delle rotazioni si
ottengono i prodotti scalari, e quindi gli strati di una rete neurale.

**4. Decifratura.** Solo chi ha la chiave segreta può togliere il rumore e riottenere
l'array. Il risultato è **approssimato**: il rumore introduce un piccolo errore,
che qui resta intorno a 10⁻³ sui punteggi finali, troppo piccolo per cambiare la cifra
riconosciuta.

## 5. Adattare la rete: im2col e attivazioni x²

### 5.1 La codifica im2col

Una convoluzione in chiaro fa scorrere il filtro 7×7 sull'immagine e, per ogni
posizione, legge i 49 pixel della finestra. Sul cifrato questo non è possibile: CKKS
vede l'immagine come un unico array di slot e non può "andare a prendere" il pixel
in posizione (i, j), perché per farlo dovrebbe sapere cosa c'è dentro.

Per questo ho dovuto inserire **im2col** (*image to column*), che riordina i pixel
dell'immagine **prima della cifratura**, sul client, in un formato adatto a CKKS:

- ognuna delle 64 finestre 7×7 diventa una **colonna**;
- ogni riga contiene lo stesso pixel (per esempio "il primo in alto a sinistra") di
  tutte le finestre;
- si ottiene una matrice 64 × 64 = 4096 slot (49 righe usate, le altre a zero).

Con questa disposizione il server calcola un canale della convoluzione così:
moltiplica ogni riga per il peso corrispondente del filtro (tutte le finestre insieme,
con una sola moltiplicazione) e somma le 49 righe con delle rotazioni. Ogni colonna
diventa un valore della mappa 8×8. Sono solo somme, moltiplicazioni e rotazioni.

![Confronto animato: a sinistra il kernel scorre sull'immagine in chiaro una finestra alla volta, a destra im2col mette le finestre in colonna e il server le calcola tutte insieme](docs/img/im2col.gif)

*A sinistra, in chiaro, il kernel 7×7 scorre
sull'immagine: per ogni finestra fa 49 prodotti e una somma e riempie una cella della
mappa 8×8. A destra, nello stesso momento, il client mette la stessa finestra nella
colonna con lo stesso numero. In alto a destra sono indicate le cinque fasi: im2col e
cifratura sul client, poi moltiplicazione, rotazioni e risultato sul server. Una
volta cifrata la matrice, al server bastano una
moltiplicazione per i pesi del kernel (ripetuti su ogni riga) e 6 rotazioni, ciascuna
seguita da una somma, per ottenere tutti i 64 valori insieme: la mappa è identica.
Senza im2col il server dovrebbe procedere come a sinistra, una finestra alla volta:
64 moltiplicazioni e 640 rotazioni per canale, con i risultati sparsi in ciphertext
separati, da ricomporre con altre maschere e un livello in più.*

Riordinare i pixel non rivela nulla: la disposizione dipende solo dalla forma 28×28,
non dal contenuto, e l'immagine viene cifrata subito dopo.

### 5.2 Le attivazioni: da ReLU a x²

Una rete convoluzionale usa normalmente la **ReLU** (`max(0, x)`) e il
**max-pooling**. Entrambi richiedono un confronto, e in CKKS non esiste un'operazione
equivalente: si possono fare solo somme e moltiplicazioni, cioè calcolare polinomi.

Ho quindi sostituito la ReLU con **x²**, il polinomio non lineare più semplice: costa
una sola moltiplicazione e mantiene la non linearità, senza la quale la rete sarebbe
equivalente a un'unica moltiplicazione per matrice. Il max-pooling è stato eliminato,
compensando con il passo 3 della convoluzione.

Non basta però sostituire la funzione in una rete già addestrata: i pesi imparati con
la ReLU non funzionano con x². Ho quindi **riaddestrato il modello**, sempre su dati in
chiaro, usando direttamente le nuove attivazioni, e ne ho verificato di nuovo
l'affidabilità:

| misura | valore |
|---|---|
| Accuratezza in chiaro (10.000 immagini di test) | **97,77%** |
| Accuratezza cifrata (100 immagini di test) | 100% |
| Predizioni cifrate identiche a quelle in chiaro | 100% |
| Scarto massimo tra punteggi cifrati e in chiaro | circa 2 × 10⁻³ |

Il modello salvato in `modello.pt` è quello dell'ultima epoca, non il picco del 98,01%
raggiunto all'epoca 7: scegliere l'epoca guardando il test set avrebbe gonfiato il
risultato.

Il training resta in chiaro perché addestrare reti neurali sul cifrato è ancora
materia di ricerca; cifrare solo l'inferenza è anche lo scenario più comune nella
pratica.

## 6. Ogni moltiplicazione consuma un primo

In CKKS il ciphertext vive "modulo" un numero molto grande, costruito come prodotto di
una catena di numeri primi. Qui la catena è:

```text
[60, 40, 40, 40, 40, 40, 40, 60]   bit di ciascun primo, 360 bit in totale
```

Quando si moltiplicano due valori codificati con scala 2⁴⁰ il risultato ha scala
2⁸⁰, e anche il rumore cresce. Per riportare la scala a 2⁴⁰ si esegue un **rescale**:
si divide per uno dei primi da 40 bit, che viene **eliminato dalla catena**. Ogni
moltiplicazione consuma quindi un primo, chiamato anche **livello**. Quando i primi
finiscono non si può più moltiplicare.

È il motivo per cui la rete è così poco profonda:

| passo | primi rimasti | dimensione del ciphertext | valori |
|---|---:|---:|---:|
| ingresso | 7 | 1,45 MB | 4096 |
| conv | 5 | 1,05 MB | 320 |
| x² | 4 | 0,86 MB | 320 |
| fc1 | 3 | 0,66 MB | 64 |
| x² | 2 | 0,46 MB | 64 |
| fc2 | 1 | 0,26 MB | 10 |

La rete arriva a un solo primo residuo: **uno strato in più richiederebbe parametri
più grandi** e quindi un calcolo più lento. La convoluzione ne consuma due, perché
oltre al prodotto con il filtro serve una moltiplicazione per creare un blocco di
valori costanti a 1 usato per il bias di fc1 (dettagli in
[Inferenza cifrata](docs/inferenza-cifrata.md)). Il ciphertext si rimpicciolisce a
ogni passo proprio perché perde un primo alla volta.

I parametri garantiscono **128 bit di sicurezza**: per un polinomio di grado 16384 lo
standard consente al massimo 438 bit di modulo, e qui se ne usano 360. I primi esterni
da 60 bit lasciano 20 bit per la parte intera, sufficienti per i punteggi finali (fino
a circa 50).

## 7. L'interfaccia web

Ho utilizzato Claude per realizzare un'interfaccia web in grado di mostrare i
passaggi uno per volta, in modo da poterli analizzare. Si disegna una cifra, si preme
**Riconosci** e una barra segue le fasi *Disegna → Cifra → Invia → Calcolo cifrato →
Restituisce → Decifra*. La barra avanza solo quando una fase avviene davvero: server e
client si scambiano un evento per ogni strato completato.

Un **ispettore** apre ogni fase con i dati reali dell'ultima cifra: preprocessing,
normalizzazione, chiavi, codifica im2col, anatomia del ciphertext, pacchetti di rete,
ogni strato e la decifratura. 
Per ogni strato una **vista didattica** decifra con la
chiave del client il risultato intermedio e lo confronta con PyTorch. È solo uno
strumento di studio: il server non può vedere quei valori. Un selettore permette anche
di eseguire tutto in chiaro, per confronto.

## 8. Le chiavi: il contesto da trasmettere prima di tutto

Prima di poter riconoscere una cifra il client deve generare le chiavi e inviare al
server il **contesto pubblico**: parametri e tutte le chiavi tranne quella segreta.

| chiave | dimensione | dove sta | a cosa serve |
|---|---:|---|---|
| Segreta | 0,85 MB | solo client | decifrare |
| Pubblica | 1,7 MB | client e server | cifrare |
| Rilinearizzazione | 12 MB | server | dopo una moltiplicazione tra ciphertext riporta il risultato da 3 a 2 polinomi |
| Galois | 312 MB | server | eseguire le rotazioni degli slot |

Il contesto pesa **326 MB**, per il 96% chiavi di Galois, che servono alle rotazioni
sia della convoluzione sia degli strati densi. Il server verifica con `is_private()`
di non aver ricevuto la chiave segreta.

**Perché pesano così tanto.** Tutto parte da un polinomio. Ha 16384 coefficienti e
ognuno viene salvato una volta per ogni primo del modulo (8 primi), in una parola da
8 byte:

```
1 polinomio = 16384 coefficienti × 8 primi × 8 byte = 1,05 MB
```

| oggetto | da cosa è fatto | calcolo | misurato |
|---|---|---:|---:|
| chiave segreta | 1 polinomio | 1,05 MB | 0,85 MB |
| chiave pubblica | 2 polinomi | 2,1 MB | 1,7 MB |
| ciphertext | 2 polinomi, ma su 7 primi | 1,84 MB | 1,45 MB |
| chiave di rilinearizzazione | 7 coppie di polinomi | 7 × 2 × 1,05 = 14,7 MB | 12 MB |
| chiavi di Galois | 26 chiavi come la precedente | 26 × 14,7 = 382 MB | 312 MB |

Le chiavi di rilinearizzazione e di Galois servono a "cambiare chiave" al ciphertext
dopo una moltiplicazione o una rotazione. Per farlo senza far esplodere il rumore,
ognuna contiene una coppia di polinomi per ciascuno dei 7 primi del ciphertext: per
questo pesa 14 volte un polinomio. Di chiavi di Galois ne servono 26, una per ogni
rotazione di ±1, ±2, ±4, … ±4096 slot: tutte le altre si ottengono combinandole
(una rotazione di 5 è una di 4 più una di 1).

I valori misurati sono circa l'80% di quelli calcolati perché SEAL comprime i dati
quando li serializza: un coefficiente modulo un primo da 40 bit occupa una parola da
64 bit, e i bit in più si comprimono.


## 9. Benchmark: in chiaro contro cifrato

Le prestazioni sono notevolmente diverse tra l'esecuzione in chiaro e quella cifrata.
Valori mediani su 20 immagini di test, su CPU, con client e server nello stesso
processo (quindi senza tempi di rete):

| operazione | in chiaro | cifrato |
|---|---:|---:|
| Inferenza di una cifra | **~1 ms** | **~4,7 s** |
| Cifratura (im2col + CKKS) | – | ~60 ms |
| Decifratura | – | ~3 ms |
| Dati inviati al server per cifra | 3 kB (784 float32) | 1,45 MB |
| Dati restituiti dal server per cifra | 10 numeri | 262 kB |
| Preparazione una tantum | – | ~5 s per le chiavi, ~9 s per serializzare il contesto, ~4 s per caricarlo sul server |

L'inferenza cifrata è circa **4.700 volte più lenta**. Ecco dove va il tempo, strato
per strato:

| strato | tempo | perché |
|---|---:|---|
| conv | ~720 ms | 4 canali, ciascuno con 49 righe da sommare tramite rotazioni |
| x² | ~25 ms | una moltiplicazione |
| **fc1** | **~3.550 ms** | matrice 256 → 64: molte rotazioni, ognuna con una chiave di Galois |
| x² | ~12 ms | una moltiplicazione |
| fc2 | ~290 ms | matrice 64 → 10, più piccola |

Le moltiplicazioni costano poco; il costo vero sono le **rotazioni**, ognuna delle
quali richiede un'operazione con una chiave di Galois. fc1, con 75% del tempo totale,
è lo strato che ne fa di più.

## 10. Verificare la rete: il server non sta barando?

Dire che "il server non vede l'immagine" è un'affermazione; ho voluto poterla
verificare. Il client registra ogni pacchetto HTTP scambiato e ne calcola dimensione,
impronta SHA-256 ed entropia. 
Il server risponde indicando l'impronta dei byte che ha ricevuto davvero, così le due parti si confermano a vicenda.

Un **rilevatore** cerca l'immagine in ogni pacchetto, in tutte le forme in cui
potrebbe uscire: file PNG (anche in base64), i 784 byte della 28×28, singole righe di
pixel come interi o come numeri decimali normalizzati. 
Per essere sicuri che il rilevatore funzioni, lo si applica anche al passaggio browser → client, che contiene
davvero il disegno: lì deve trovarlo.

| pacchetto | dimensione | entropia | immagine |
|---|---:|---:|---|
| browser → client | ~25 kB | 5,9 | trovata (controllo) |
| client → server | 1,45 MB | 7,96 | assente |
| server → client | ~6,7 MB | 6,0 | assente |

L'entropia del ciphertext, 7,96 bit per byte, è praticamente quella di byte casuali.
Nell'ispettore ogni pacchetto si può aprire byte per byte e scaricare. La stessa
verifica si può ripetere in modo indipendente con Wireshark sulla porta 5001.

Il rilevatore esclude che l'immagine viaggi in chiaro nelle forme note; la sicurezza
vera e propria dipende da CKKS e dai parametri scelti.

## 11. Limiti

- **Il client non gira nel browser.** TenSEAL non funziona nel browser, quindi il
  disegno passa dal browser al processo client sullo stesso computer prima di essere
  cifrato.
- **Vista didattica.** Per l'ispettore il server restituisce anche i ciphertext
  intermedi e i pesi del modello: la risposta pesa circa 6,7 MB invece di 262 kB.
- **Il modello non è protetto.** La cifratura protegge immagine e risultato, non i
  pesi, che restano in chiaro sul server.
- **Contesto pesante.** Basterebbe generare solo le chiavi di Galois delle rotazioni
  effettivamente usate.
- **Una cifra per ciphertext.** Si potrebbero impacchettare molte immagini negli slot,
  come in CryptoNets, per ammortizzare il costo.
- **Verifica cifrata parziale.** Provata su 100 immagini; l'intero test set
  richiederebbe circa 10 ore.

Elenco completo in [Limiti e sviluppi](docs/limiti.md).

## 12. Come provarlo

Serve Python 3.11 (testato su Windows 11).

```bash
pip install -r requirements.txt
python addestra.py              # facoltativo: scarica MNIST e riaddestra (~1 min)
python valuta_cifrato.py 100    # confronta inferenza cifrata e in chiaro su 100 immagini
python app.py                   # demo su http://127.0.0.1:5000
```

`app.py` avvia da solo il server sulla porta 5001. All'avvio il client genera le
chiavi e invia il contesto (circa 15 s, una volta sola); poi ogni cifra richiede circa
5 s. Nella demo: `Invio` riconosce, `E` carica una cifra dal test set, `I` apre
l'ispettore, `Esc` cancella.

| file | ruolo |
|---|---|
| `modello.py` | la rete `ReteCifrabile` |
| `addestra.py` | training in chiaro → `modello.pt` |
| `dati_mnist.py` | download e normalizzazione di MNIST |
| `fhe.py` | classi `Client` e `Server`: parametri CKKS, cifratura, inferenza cifrata |
| `server_fhe.py` | processo server (porta 5001) |
| `app.py` | processo client e demo web (porta 5000) |
| `rete.py` | registro dei pacchetti e rilevatore |
| `valuta_cifrato.py` | confronto tra inferenza cifrata e in chiaro |
| `static/` | interfaccia web e ispettore |

## 13. Documentazione di dettaglio

| documento | contenuto |
|---|---|
| [Architettura](docs/architettura.md) | i due processi, cosa viaggia tra loro, flusso di una richiesta |
| [Modello e training](docs/modello-e-training.md) | la rete, i dati, il training e i risultati per epoca |
| [Inferenza cifrata](docs/inferenza-cifrata.md) | parametri CKKS, codifica im2col, bias inglobato, livelli |
| [Demo web](docs/demo-web.md) | la vista principale, la barra dei passi, i tasti |
| [Ispettore](docs/ispettore.md) | le 13 pagine di dettaglio, una per fase |
| [Verifica di rete](docs/verifica-di-rete.md) | registro dei pacchetti, rilevatore, conferma SHA-256 |
| [API](docs/api.md) | endpoint HTTP del server e del client |
| [Decisioni e problemi risolti](docs/decisioni.md) | le scelte progettuali e perché |
| [Limiti e sviluppi](docs/limiti.md) | cosa non fa e come si potrebbe estendere |

## Riferimenti

- Cheon, Kim, Kim, Song, *Homomorphic Encryption for Arithmetic of Approximate
  Numbers* (CKKS), ASIACRYPT 2017.
- Benaissa et al., *TenSEAL: A Library for Encrypted Tensor Operations Using
  Homomorphic Encryption*, ICLR 2021 Workshop.
  [arXiv:2104.03152](https://arxiv.org/abs/2104.03152)
- Gilad-Bachrach et al., *CryptoNets: Applying Neural Networks to Encrypted Data
  with High Throughput and Accuracy*, ICML 2016.
- Halevi, Shoup, *Algorithms in HElib*, CRYPTO 2014: il metodo diagonale usato per
  il prodotto matrice-vettore.
