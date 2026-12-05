# Sécurité — Stockat

## Modèle de sécurité

Stockat est conçu selon une approche **100 % locale** :

- Toutes les données métier restent sur l'ordinateur de l'utilisateur (IndexedDB + sauvegardes JSON dans `Documents\Stockat\sauvegardes`).
- Aucune donnée métier n'est transmise vers un serveur distant.
- Les seuls appels réseau concernent la vérification et le téléchargement des mises à jour officielles depuis `github.com/hugodavion/stockat` (Releases), ainsi que le serveur HTTP éphémère sur le réseau Wi-Fi local lorsque l'utilisateur active l'envoi de photo depuis son téléphone.
- Le packaging Electron applique les verrous de sécurité (`@electron/fuses`) et le CI exécute `npm audit --omit=dev --audit-level=high`.

## Signaler une vulnérabilité

Si vous découvrez une faille de sécurité :

1. **Ne créez pas d'issue publique** détaillant l'exploitation.
2. Utilisez l'onglet **Security → Advisories → Report a vulnerability** sur GitHub (ou contactez le mainteneur via son profil GitHub `hugodavion`).
3. Décrivez les étapes de reproduction et la version de Stockat concernée.

Une réponse et un correctif seront priorisés dès réception.
