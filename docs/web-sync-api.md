# Stockat Web Sync API — Protocole v1

Ce document décrit l'interface HTTP optionnelle permettant de relier un site web (boutique en ligne, vitrine avec réservation, passerelle vers un CMS) à **Stockat**.

- La fonctionnalité est **désactivée par défaut** dans Stockat : aucune requête réseau n'est émise tant qu'elle n'est pas configurée dans *Réglages → Boutique en ligne*.
- Toutes les requêtes sont effectuées par le processus principal Electron en **HTTPS** (sauf `http://localhost` / `http://127.0.0.1` en développement local).
- Stockat reste seul maître du catalogue : il pousse les articles publiés et récupère les ventes / réservations passées sur le site.

## Authentification et en-têtes communs

Préfixe configuré dans Stockat : `<baseUrl>` (sans slash final, ex. `https://mon-site.fr/api/stockat`).

Chaque requête inclut :
- `Authorization: Bearer <apiKey>`
- `X-Stockat-Protocol: 1`

## Règles transversales importantes

1. **Prix toujours TTC en centimes (EUR)** :
   - `PUT /catalog` envoie toujours des prix TTC (`salePriceCents`). Si une boutique saisit ses prix en HT dans Stockat, chaque article est converti en TTC selon son propre régime/taux.
   - `GET /orders` doit toujours renvoyer des montants TTC entiers en centimes (`unitPriceCents > 0`, `delivery.feeCents >= 0`, `deposit.amountCents >= 0`).
2. **Idempotence** :
   - Chaque commande ou réservation web porte un `externalOrderId` unique et stable.
   - Stockat ne duplique jamais un `externalOrderId` déjà importé.
3. **Protection anti-survente côté site** :
   - Lorsque le site reçoit `PUT /catalog`, il **doit soustraire** des quantités `sellable` reçues toutes ses propres commandes / réservations encore à l'état `pending` (non acquittées par Stockat). Ainsi, un envoi catalogue concurrent ne ré-affiche jamais un article déjà commandé en ligne.
4. **Confidentialité** :
   - Stockat n'envoie jamais le prix d'achat, la marge, le seuil d'alerte, les notes internes, l'emplacement, la provenance, la facture fournisseur, le dépôt-vente ni le taux/régime de TVA interne.

## Points de terminaison

### 1. `GET <baseUrl>/status`

Vérifie la connexion et retourne la liste des identifiants de photos déjà stockés côté site.

Réponse `200 OK` :
```json
{
  "ok": true,
  "protocolVersion": 1,
  "siteName": "Ma Boutique",
  "knownPhotoIds": ["photo-uuid-1", "photo-uuid-2"]
}
```

### 2. `PUT <baseUrl>/photos/:photoId`

Téléverse une photo manquante référencée par un article publié.

- En-têtes : `Content-Type: image/jpeg` (ou `image/webp` / `image/png`), `X-Product-Id: <productId>`
- Corps : binaire de l'image (≤ 2 Mo)
- Réponse `200 OK` ou `201 Created` : `{ "ok": true, "photoId": "photo-uuid-1" }`

### 3. `PUT <baseUrl>/catalog`

Envoie l'instantané complet des articles publiés (`webPublished === true`, non archivés, prix de vente > 0).

- Un article absent de `items` doit être masqué / dépublié sur le site.
- Un article avec `status: "vendu"` ou `status: "restauration"` est transmis avec `sellable: 0` (le site peut afficher un badge « Vendu » ou le masquer à sa convenance).

```json
{
  "protocolVersion": 1,
  "syncedAt": "2026-12-21T10:00:00.000Z",
  "currency": "EUR",
  "pricesAreTtc": true,
  "items": [
    {
      "id": "prod-uuid",
      "reference": "M246",
      "name": "Buffet bas en chêne massif",
      "description": "Buffet années 60 restauré",
      "category": "Buffets",
      "rayon": "Meubles",
      "salePriceCents": 65000,
      "available": 1,
      "reserved": 0,
      "sellable": 1,
      "status": "en_stock",
      "photoIds": ["photo-uuid-1"],
      "dimensions": {
        "widthCm": 160,
        "heightCm": 82,
        "depthCm": 45,
        "lengthCm": null,
        "diameterCm": null
      },
      "material": "Chêne massif",
      "era": "Années 60",
      "style": "Scandinave",
      "condition": "restaure",
      "customFields": { "Finition": "Huile mate" },
      "updatedAt": "2026-12-21T09:45:00.000Z"
    }
  ]
}
```

Réponse `200 OK` : `{ "ok": true, "syncedCount": 1 }`

### 4. `GET <baseUrl>/orders?status=pending`

Retourne les ventes et réservations web en attente d'import dans Stockat.

- `kind: "sale"` accepte plusieurs lignes (`lines`).
- `kind: "reservation"` accepte **une seule ligne** (`line`) par entrée. Si un visiteur réserve deux articles, le site émet deux entrées avec des `externalOrderId` distincts. Les réservations web sont finalisées ou annulées dans Stockat en v1.
- Valeurs admises pour `payment.method` / `deposit.method` : `non_renseigne`, `especes`, `carte`, `virement`, `cheque`, `autre`.
- Valeurs admises pour `delivery.status` : `non_requise`, `a_planifier`, `planifiee`, `livree`, `annulee`.

```json
{
  "orders": [
    {
      "externalOrderId": "web-ord-2026-0001",
      "kind": "sale",
      "createdAt": "2026-12-21T09:50:00.000Z",
      "customer": {
        "name": "Camille Martin",
        "email": "camille@exemple.fr",
        "phone": "0600000000",
        "address": "12 rue des Lilas, 24000 Périgueux"
      },
      "lines": [
        { "productId": "prod-uuid", "quantity": 1, "unitPriceCents": 65000 }
      ],
      "payment": { "method": "carte", "reference": "pay_ref_123" },
      "delivery": {
        "status": "a_planifier",
        "address": "12 rue des Lilas, 24000 Périgueux",
        "feeCents": 4500,
        "note": "Livraison rez-de-chaussée"
      },
      "note": "Commande site web #2026-0001"
    },
    {
      "externalOrderId": "web-res-2026-0002",
      "kind": "reservation",
      "createdAt": "2026-12-21T09:55:00.000Z",
      "expiresAt": "2026-12-28T09:55:00.000Z",
      "customer": {
        "name": "Luc Bernard",
        "email": "luc@exemple.fr",
        "phone": "0611111111",
        "address": ""
      },
      "line": { "productId": "prod-uuid-2", "quantity": 1, "unitPriceCents": 32000 },
      "deposit": { "amountCents": 0, "method": "non_renseigne", "reference": "" },
      "note": "Passage prévu en boutique"
    }
  ]
}
```

### 5. `POST <baseUrl>/orders/:externalOrderId/ack`

Appelé par Stockat uniquement après enregistrement local réussi (ou classement manuel d'un conflit).

Vente importée :
```json
{ "outcome": "imported", "localSaleId": "sale-uuid", "receiptNumber": "INV-2026-000042" }
```

Réservation importée :
```json
{ "outcome": "imported", "localReservationId": "res-uuid" }
```

Conflit classé manuellement (ex. article déjà vendu en boutique, remboursement effectué hors Stockat) :
```json
{ "outcome": "dismissed", "reason": "Article déjà vendu en boutique" }
```

Réponse `200 OK` : `{ "ok": true }`
