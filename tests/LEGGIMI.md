# Prove automatiche di HealthFit

Le prove aprono l'app vera (index.html) in un browser senza schermo, con **dati inventati** (`dati-finti.js`, mai dati veri: il repository è pubblico) e senza rete esterna.

    node tests/prove.js --base origin/main      # tutte (circa 1 minuto)
    node tests/prove.js --solo=bilancia         # solo quelle col nome che contiene la parola

Coprono: apertura dell'app e di tutte le pagine principali senza errori, calcolo delle calorie, dati salvati che restano dopo la riapertura, corsa e carico, i casi del 26/12 (pesata anomala, bilancia con il solo primo messaggio, corsa riconosciuta a metà e poi arrivata dall'orologio, stessa corsa da telefono e orologio, giorno dopo un extra), il controllo dei valori impossibili e la versione/cache salite.

**Pubblicare**: caricare sul ramo `prova` (partendo dall'ultimo main). La Action `.github/workflows/prove.yml` esegue le prove e, solo se passano, porta la versione su `main` (GitHub Pages la pubblica). Se una versione caricata direttamente su `main` non passa, la Action rimette da sola l'ultima versione buona (tag `ultima-buona`).

Nuovo errore trovato? Aggiungi una prova in `prove.js` che lo riproduce **prima** di correggerlo.

Prova del percorso ramo prova → main fatta il 26/12/2026.
