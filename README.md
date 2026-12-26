# Koma — Komga-sarjakuva- ja mangalukija

**Koma** on React Native / Expo -pohjainen mobiili- ja tablettisovellus [Komga](https://komga.org/)-sarjakuvapalvelimelle.

## Ominaisuudet

- **Sivutason synkronointi eri laitteiden välillä** Komgan oman `read-progress`-rajapinnan kautta (`PATCH/DELETE /api/v1/books/{bookId}/read-progress`).
- **Offline-synkronointijono & ristiriitojen tunnistus:** puskuroi sivunvaihdot `AsyncStorage`:en verkkokatkojen yli, yhdistää saman kirjan päivitykset ja näyttää selkeän valintabannerin jos toinen laite on lukenut eri sivulle.
- **Lukusuunnat:** länsimainen (**LTR**), manga (**RTL**) ja **Webtoon** (saumaton pystyvieritys). Perii oletuksena Komgan sarjakohtaisen lukusuunnan ja tukee sarjakohtaisia ylikirjoituksia.
- **Tabletin aukeamanäkymä:** automaattinen 2 sivun rinnakkaisnäkymä vaaka-asennossa, kansisivun erottelu ja leveiden kaksoissivujen automaattinen tunnistus.
- **Älykäs sivujen esilataus:** liukuva esilatausikkuna `expo-image`-välimuistiin (erikseen säädettävä Wi-Fi:lle ja mobiilidatalle).
- **Kirjautuminen:** tuki sekä **Komga API-avaimelle (`X-API-Key`)** että **sähköposti & salasana (`Basic Auth`)** -kirjautumiselle (`expo-secure-store`).
- **Selaus:** Etusivu (*Jatka lukemista*, *Seuraavaksi vuorossa*, *Viimeksi lisätyt*), Kirjastot & Sarjat suodattimilla, Kokoelmat & Lukulistat sekä haku.
- **Responsiivinen käyttöliittymä:** puhelimilla alavalikko (Tabs), tableteilla vasen sivupalkki (Navigation Rail).

## Käyttöönotto (Expo Go)

```powershell
npm install
npx expo start
```

Skannaa QR-koodi Android- tai iOS-laitteella **Expo Go** -sovelluksella.

> **Huomio kotipalvelimen HTTP-yhteyksistä:** Paikallisverkon `http://`-osoitteet (esim. `http://192.168.1.50:25600`) on sallittu konfiguraatiossa (`expo-build-properties` Androidille ja `NSAllowsLocalNetworking` iOS:lle).

## Testit ja tyyppitarkistus

```powershell
npx tsc --noEmit
npm test -- --watchAll=false
```

## Komga API-avaimen luonti

Avaa Komgan web-käyttöliittymä → **Oma tili (Account Settings)** → **API-avaimet (API Keys)** → **Luo uusi avain**. Liitä avain Koman kirjautumisruutuun.
