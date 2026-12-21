# Sécurité — Stockat

## Modèle de sécurité

Stockat est conçu selon une approche **local-first** :

- Toutes les données métier restent sur l'ordinateur de l'utilisateur (IndexedDB + sauvegardes JSON dans `Documents\Stockat\sauvegardes`).
- Par défaut, aucune donnée métier n'est transmise vers un serveur distant. Les seuls appels réseau automatiques concernent la vérification et le téléchargement des mises à jour officielles depuis `github.com/hugodavion/stockat` (Releases, vérifiées par empreinte SHA-512).
- **Photo depuis le téléphone (optionnel)** : serveur HTTP éphémère limité au Wi-Fi local pendant la session de prise de photo.
- **Accès téléphone et tablette sur Wi-Fi local (optionnel, désactivé par défaut)** :
  - Serveur HTTP sur le port `47322` restreint aux adresses privées (RFC 1918, loopback, IPv6 privé et Tailscale `100.64.0.0/10`) — toute IP publique est refusée (`403`).
  - Appairage à usage unique (QR code ou PIN à 6 chiffres valable 5 minutes, anti-force brute), cookie de session `HttpOnly; SameSite=Lax` (30 jours glissants) stocké uniquement sous forme de hachage SHA-256 dans `%AppData%\Le Comptoir\lan-access.json` (jamais dans les sauvegardes) et révocable instantanément depuis le PC.
  - Protection anti-DNS-rebinding (en-tête `Host`), protection CSRF (`X-Stockat-Lan` + `Origin` + `Sec-Fetch-Site`), liste blanche fermée de méthodes RPC côté Electron et côté hôte, et restriction des opérations critiques (`Restaurer`, `Tout effacer`) à l'ordinateur.
  - À activer uniquement sur un Wi-Fi privé protégé par mot de passe ou via un VPN privé chiffré (type Tailscale).
- **Boutique en ligne — Stockat Web Sync v1 (optionnel, désactivé par défaut)** :
  - Appels effectués uniquement par le processus principal Electron en **HTTPS** vers l'URL configurée par l'utilisateur (`docs/web-sync-api.md`).
  - Clé API chiffrée par Windows (`safeStorage`) et jamais exportée dans les sauvegardes JSON.
  - Aucune donnée interne n'est transmise (ni prix d'achat, ni marge, ni notes internes, ni dépôt-vente, ni régime de TVA interne).
- Le packaging Electron applique les verrous de sécurité (`@electron/fuses`), la protection mono-instance avec fermeture sécurisée et le CI exécute `npm audit --omit=dev --audit-level=high`.

## Signaler une vulnérabilité

Si vous découvrez une faille de sécurité :

1. **Ne créez pas d'issue publique** détaillant l'exploitation.
2. Utilisez l'onglet **Security → Advisories → Report a vulnerability** sur GitHub (ou contactez le mainteneur via son profil GitHub `hugodavion`).
3. Décrivez les étapes de reproduction et la version de Stockat concernée.

Une réponse et un correctif seront priorisés dès réception.
