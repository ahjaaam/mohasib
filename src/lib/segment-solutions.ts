import type { Solution } from "./solutions";
import { businessSegments } from "./segments";

type SegmentContent = Omit<Solution, "slug" | "label" | "short">;

const content: Record<(typeof businessSegments)[number]["slug"], SegmentContent> = {
  startups: {
    title: "Posez les bases de votre gestion. Faites grandir votre projet.",
    description: "Des premières factures au suivi des dépenses, réunissez vos données financières dans Mohasib pour accompagner les débuts de votre startup.",
    prompt: "Résume mes dépenses du mois et les factures clients encore à encaisser.",
    response: "L’assistant vous aide à lire les données disponibles dans votre espace. Vérifiez les factures et les transactions pour préparer vos prochaines actions.",
    previewTitle: "Le suivi de votre startup", rows: [["Facturation", "Premiers clients"], ["Dépenses", "Suivi des achats"], ["Pilotage", "Synthèses de l’activité"]], next: "Faire le point sur votre activité",
    benefits: [
      { title: "Facturez vos premiers clients", text: "Préparez des devis, des factures et des avoirs, puis suivez les règlements sans multiplier les fichiers." },
      { title: "Comprenez vos dépenses", text: "Centralisez vos justificatifs et importez vos transactions pour garder une trace des dépenses liées au lancement de votre projet." },
      { title: "Adaptez votre offre à votre croissance", text: "Commencez avec la facturation gratuite, puis choisissez une offre adaptée à vos volumes de documents et à vos besoins de collaboration." },
    ],
    questions: [
      { question: "Peut-on commencer gratuitement ?", answer: "Oui. L’offre gratuite permet de créer des devis, factures et avoirs et de suivre simplement les règlements. Les fonctions d’OCR et d’analyse dépendent de votre offre." },
      { question: "L’assistant peut-il m’aider à suivre mes dépenses ?", answer: "Oui, il peut proposer une synthèse à partir des transactions et informations disponibles dans votre espace. Importez et vérifiez vos données pour obtenir une lecture utile." },
    ],
  },
  "petites-entreprises": {
    title: "Moins de tâches dispersées. Plus de visibilité sur votre entreprise.",
    description: "Retrouvez vos factures, vos dépenses et vos échéances au même endroit. Mohasib aide les petites entreprises à organiser leur gestion et à préparer leur dossier comptable.",
    prompt: "Quelles factures sont en retard et quels paiements dois-je préparer ?",
    response: "Consultez les échéances et les règlements enregistrés, puis vérifiez les encaissements avant de préparer vos relances.",
    previewTitle: "Votre gestion quotidienne", rows: [["Clients", "Factures et règlements"], ["Fournisseurs", "Dépenses et échéances"], ["Comptable", "Pièces et exports"]], next: "Organiser votre suivi",
    benefits: [
      { title: "Gardez vos factures à jour", text: "Créez vos documents commerciaux et retrouvez les montants réglés ou restant à encaisser depuis votre espace." },
      { title: "Réunissez vos dépenses et vos pièces", text: "Ajoutez vos justificatifs au fil de l’eau et utilisez l’extraction des informations selon votre offre, en contrôlant les données avant de les enregistrer." },
      { title: "Facilitez les échanges avec votre comptable", text: "Classez vos pièces, vérifiez vos transactions et préparez les exports disponibles dans votre offre pour transmettre un dossier organisé." },
    ],
    questions: [
      { question: "Quelle offre choisir pour une petite entreprise ?", answer: "L’offre Essentiel réunit factures, dépenses, échéances et un volume mensuel d’OCR. Business ajoute notamment l’import bancaire et des fonctions d’automatisation. Comparez les limites sur la page Tarifs." },
      { question: "Puis-je continuer à travailler avec mon comptable ?", answer: "Oui. Mohasib vous aide à préparer les pièces et les informations ; votre comptable garde son rôle de contrôle et de validation." },
    ],
  },
  "entreprises-intermediaires": {
    title: "Structurez votre gestion à mesure que votre activité prend de l’ampleur.",
    description: "Centralisez vos documents, suivez vos mouvements bancaires et préparez vos exports. Une base commune pour les entreprises dont les volumes et les équipes se développent.",
    prompt: "Fais une synthèse des dépenses et des créances clients à surveiller ce mois-ci.",
    response: "L’assistant peut résumer les informations de votre espace et vous orienter vers les factures ou transactions à examiner avec votre équipe.",
    previewTitle: "Une activité mieux organisée", rows: [["Volumes", "Documents centralisés"], ["Banque", "Transactions à vérifier"], ["Équipe", "Accès selon votre offre"]], next: "Structurer votre gestion",
    benefits: [
      { title: "Centralisez les documents de gestion", text: "Réduisez la dispersion des factures et des justificatifs en les réunissant dans votre espace de travail." },
      { title: "Reliez transactions et factures", text: "Avec l’offre adaptée, importez vos relevés bancaires et vérifiez l’affectation des paiements aux bonnes factures." },
      { title: "Dimensionnez votre accompagnement", text: "Discutez d’une offre sur mesure si vos besoins dépassent les volumes OCR, le nombre d’utilisateurs ou les fonctionnalités des offres standard." },
    ],
    questions: [
      { question: "Peut-on travailler à plusieurs ?", answer: "Oui, selon votre offre. Business inclut trois utilisateurs pour une entreprise. Pour d’autres besoins d’accès ou plusieurs entreprises, contactez-nous pour étudier une offre sur mesure." },
      { question: "Comment traiter un volume de documents plus élevé ?", answer: "Les offres ont des volumes OCR mensuels définis. Une offre sur mesure permet d’étudier un volume adapté à votre organisation." },
    ],
  },
  "grandes-entreprises": {
    title: "Une offre construite autour de votre organisation.",
    description: "Vos besoins en volumes, utilisateurs et intégrations méritent une discussion dédiée. Définissez avec l’équipe Mohasib le périmètre d’une solution adaptée à votre entreprise.",
    prompt: "Aide-moi à identifier les dépenses et les créances à examiner dans cet espace.",
    response: "L’assistant s’appuie sur les données accessibles dans l’espace pour proposer une synthèse. Vos équipes vérifient les informations avant de prendre leurs décisions.",
    previewTitle: "Votre projet sur mesure", rows: [["Périmètre", "Fonctionnalités à définir"], ["Volumes", "Documents et utilisateurs"], ["Déploiement", "Accompagnement à étudier"]], next: "Définir vos besoins",
    benefits: [
      { title: "Définissez le bon périmètre", text: "Présentez vos processus de facturation, de collecte documentaire et de préparation comptable pour identifier les fonctions pertinentes pour votre organisation." },
      { title: "Étudiez vos besoins d’intégration", text: "Échangez avec notre équipe sur les connexions et automatisations souhaitées. Leur faisabilité et leur périmètre sont à définir ensemble." },
      { title: "Préparez un accompagnement adapté", text: "Construisez une proposition sur devis en fonction du nombre d’entreprises, des utilisateurs, des volumes documentaires et du support nécessaires." },
    ],
    questions: [
      { question: "Existe-t-il une offre pour les grandes entreprises ?", answer: "L’offre Sur mesure sert à étudier vos besoins spécifiques. Contactez notre équipe pour définir le périmètre, la faisabilité et la tarification de votre projet." },
      { question: "Toutes les intégrations sont-elles disponibles ?", answer: "Les intégrations personnalisées sont étudiées avec notre équipe. Une connexion à votre système existant doit être évaluée et confirmée avant tout engagement." },
    ],
  },
  "independants-freelances": {
    title: "Votre gestion avance. Vous restez concentré sur vos missions.",
    description: "Préparez vos devis, facturez vos clients et suivez vos règlements avec Mohasib. Une gestion plus simple pour les indépendants, solopreneurs et freelances.",
    prompt: "Prépare un devis pour une mission de conseil à 5 000 DH HT.",
    response: "L’assistant vous aide à préparer un brouillon. Complétez le client, les prestations et les mentions nécessaires avant de finaliser votre devis.",
    previewTitle: "Du devis au règlement", rows: [["Mission", "Devis et facture"], ["Client", "Coordonnées et documents"], ["Règlement", "Montants à encaisser"]], next: "Préparer votre prochain devis",
    benefits: [
      { title: "Passez rapidement du devis à la facturation", text: "Créez vos devis et factures, retrouvez vos clients et téléchargez les documents PDF à leur transmettre." },
      { title: "Suivez ce qui doit vous être payé", text: "Enregistrez les règlements et repérez les montants encore en attente pour préparer vos relances." },
      { title: "Organisez vos dépenses professionnelles", text: "Si vous avez besoin de centraliser vos dépenses et justificatifs, choisissez une offre adaptée et préparez les pièces utiles à votre comptable." },
    ],
    questions: [
      { question: "La facturation suffit-elle pour commencer ?", answer: "Vous pouvez commencer avec l’offre gratuite pour vos devis, factures, avoirs et le suivi simple des règlements. Les offres payantes ajoutent notamment la gestion des dépenses et des justificatifs." },
      { question: "Dois-je passer par l’assistant pour créer une facture ?", answer: "Non. Vous pouvez utiliser directement les écrans de facturation. L’assistant est une autre façon de préparer un brouillon, selon votre offre." },
    ],
  },
  "professions-liberales": {
    title: "Une gestion claire pour votre activité libérale.",
    description: "Suivez votre facturation, vos règlements et vos dépenses professionnelles. Mohasib vous aide à organiser la gestion administrative et à préparer les échanges avec votre comptable.",
    prompt: "Quelles factures de prestations restent à encaisser ce mois-ci ?",
    response: "L’assistant peut vous aider à retrouver les créances enregistrées dans votre espace. Vérifiez les règlements reçus avant de contacter vos clients.",
    previewTitle: "Votre suivi professionnel", rows: [["Prestations", "Facturation et règlements"], ["Dépenses", "Justificatifs classés"], ["Comptable", "Dossier à préparer"]], next: "Suivre votre activité",
    benefits: [
      { title: "Retrouvez vos prestations et vos règlements", text: "Créez vos documents de facturation, retrouvez vos clients et suivez les paiements enregistrés dans votre espace." },
      { title: "Classez vos frais professionnels", text: "Réunissez vos justificatifs et suivez vos dépenses avec l’offre adaptée pour préparer votre dossier au fil de l’eau." },
      { title: "Gardez une vue d’ensemble", text: "Consultez vos indicateurs et interrogez l’assistant sur les données financières disponibles pour identifier les éléments à vérifier." },
    ],
    questions: [
      { question: "Mohasib remplace-t-il mon logiciel métier ?", answer: "Mohasib sert à la gestion financière et à la préparation comptable. Les besoins propres à votre profession doivent être évalués séparément ; contactez-nous pour vérifier le périmètre adapté." },
      { question: "Puis-je préparer mon dossier pour mon comptable ?", answer: "Oui. Vous pouvez organiser vos pièces et préparer les exports inclus dans votre offre. Votre comptable contrôle les informations et valide le traitement applicable à votre activité." },
    ],
  },
};

export const segmentSolutions: Solution[] = businessSegments.map((segment) => ({
  ...segment,
  ...content[segment.slug],
}));
