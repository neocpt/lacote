# La Cote

Appli Android de suivi des marchés : indices, devises, matières premières, valeurs suivies, alertes de prix et fils d'articles. Sans compte ni clé.

Portefeuille : import de Trade Republic, courbe comparée à un ETF Monde, sauvegarde dans un fichier.

Cours : Yahoo Finance (accès non officiel, parfois en retard de 15 minutes) ; LS Exchange pour les actions détenues, comme Trade Republic. Articles : fils RSS publics.

- Installer : télécharger `lacote.apk` dans les versions publiées (Releases). Les suivantes se proposent dans l'appli.
- Tests : `node --test tests/core.test.js`
- Aperçu sur PC : `node tests/preview.js`, puis http://localhost:8123
- Publier : `node publier.js "Ce qui change"`
