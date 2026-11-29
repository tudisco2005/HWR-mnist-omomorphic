"""Rete neurale compatibile con la crittografia omomorfica.

CKKS sa fare solo somme e moltiplicazioni, quindi:
  - niente ReLU, niente max-pooling: l'attivazione è x² (un polinomio);
  - la rete è poco profonda, perché ogni moltiplicazione consuma un livello
    del modulo del ciphertext.

Architettura:  conv(1→4, 7x7, stride 3) → x² → fc(256→64) → x² → fc(64→10)
"""

from torch import nn

KERNEL = 7 # dim kernel conv
STRIDE = 3 # passo conv
CANALI = 4 # mappe di conv
LATO_USCITA_CONV = (28 - KERNEL) // STRIDE + 1  # 8 
NASCOSTI = 64 # strato di neuroni nascosti


class ReteCifrabile(nn.Module):
    def __init__(self):
        super().__init__()
        # 1 canale in ingresso (scala di grigi) → 4 mappe 8x8.
        # Lo stride 3 sostituisce il max-pooling, che sul cifrato non si può fare.
        self.conv1 = nn.Conv2d(1, CANALI, kernel_size=KERNEL, stride=STRIDE)
        self.fc1 = nn.Linear(CANALI * LATO_USCITA_CONV**2, NASCOSTI)  # 256 → 64
        self.fc2 = nn.Linear(NASCOSTI, 10)  # 64 → un punteggio per cifra

    def forward(self, x):
        # Stessa sequenza di operazioni eseguita sul cifrato in fhe.Server:
        # ogni riga qui corrisponde a uno strato della pipeline cifrata.
        x = self.conv1(x)  # N x 4 x 8 x 8
        x = x * x  # x² al posto della ReLU: è un polinomio, CKKS lo sa calcolare
        x = x.view(x.shape[0], -1)  # N x 256, canale per canale (come pack_vectors)
        x = self.fc1(x)
        x = x * x
        return self.fc2(x)  # punteggi grezzi (logit), senza softmax
