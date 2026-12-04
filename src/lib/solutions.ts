import { businessServiceSolutions } from "./business-services";

export type Solution = {
  slug: string;
  label: string;
  short: string;
  title: string;
  description: string;
  prompt: string;
  response: string;
  previewTitle: string;
  rows: [string, string][];
  next: string;
  benefits: { title: string; text: string }[];
  questions: { question: string; answer: string }[];
};

export const solutions: Solution[] = [
  {
    slug: "facturation", label: "Facturation", short: "Facturez gratuitement, en quelques instants.",
    title: "Moins de temps à facturer. Plus de temps pour votre activité.",
    description: "Créez vos factures gratuitement, retrouvez vos clients et suivez vos règlements. Avec Mohasib, vous pouvez aussi commencer par une simple demande à l’assistant.",
    prompt: "Prépare une facture pour Atlas Studio : une prestation de design à 3 000 DH HT.",
    response: "Voici le brouillon à vérifier. Complétez les informations du client et confirmez la TVA applicable avant de finaliser votre facture.",
    previewTitle: "Brouillon de facture", rows: [["Client", "Atlas Studio"], ["Prestation", "Design"], ["Montant HT", "3 000 DH"]], next: "Vérifier le brouillon",
    benefits: [
      { title: "Commencez avec vos mots", text: "Décrivez la prestation, le client et le montant. L’assistant vous aide à préparer un brouillon de facture." },
      { title: "Retrouvez vos informations", text: "Vos clients, vos prestations et vos factures restent dans le même espace pour faciliter les prochaines créations." },
      { title: "Gardez la main jusqu’à l’envoi", text: "Vérifiez les montants, les mentions et les conditions de paiement. Finalisez ensuite votre facture et téléchargez son PDF." },
    ],
    questions: [
      { question: "La facturation est-elle gratuite ?", answer: "Oui, Mohasib propose un espace de facturation gratuit. Les fonctionnalités de l’assistant et les limites des autres services dépendent de votre offre ; retrouvez leur détail sur la page Tarifs." },
      { question: "Puis-je créer une facture sans utiliser l’IA ?", answer: "Oui. Vous pouvez utiliser le formulaire de création de facture directement. L’assistant est une autre façon de commencer, selon votre préférence." },
    ],
  },
  {
    slug: "paiements-echeances", label: "Paiements & échéances", short: "Gardez une longueur d’avance sur les règlements.",
    title: "Sachez qui doit vous payer. Anticipez ce que vous devez régler.",
    description: "Retrouvez les factures en attente, les retards et les prochaines échéances. Une vue claire pour prioriser vos relances et préparer vos paiements.",
    prompt: "Quelles factures clients dois-je relancer en priorité ?",
    response: "Commencez par les factures en retard, puis vérifiez les règlements reçus avant de contacter vos clients. Voici les éléments à examiner dans cet exemple.",
    previewTitle: "Règlements à suivre", rows: [["Atlas Studio", "3 000 DH · en retard"], ["Maison Amane", "1 200 DH · à venir"], ["Prochaine action", "Vérifier les encaissements"]], next: "Ouvrir le suivi des paiements",
    benefits: [
      { title: "Priorisez vos relances", text: "Identifiez les factures clients en retard et les montants restant à encaisser pour concentrer vos efforts au bon endroit." },
      { title: "Anticipez vos échéances", text: "Suivez les dates de règlement de vos factures fournisseurs et les montants à préparer, sans dépendre de votre mémoire." },
      { title: "Posez une question précise", text: "Demandez à l’assistant un point sur vos créances clients, puis retrouvez les factures concernées dans votre espace." },
    ],
    questions: [
      { question: "Mohasib encaisse-t-il les paiements à ma place ?", answer: "Cette solution sert à suivre les règlements et les échéances. Vous enregistrez et vérifiez les paiements dans votre espace afin de conserver un suivi à jour." },
      { question: "Comment garder un suivi fiable ?", answer: "Renseignez les dates d’échéance et les règlements reçus, puis vérifiez leur affectation aux bonnes factures. L’analyse de l’assistant s’appuie sur ces informations." },
    ],
  },
  {
    slug: "depenses-transactions", label: "Dépenses & transactions", short: "Comprenez où va votre argent.",
    title: "Vos mouvements, réunis. Vos dépenses, plus lisibles.",
    description: "Importez vos relevés, vérifiez vos transactions et rapprochez vos paiements des factures. Demandez ensuite à l’assistant de vous aider à comprendre vos dépenses.",
    prompt: "Résume mes dépenses du mois et les postes les plus importants.",
    response: "Dans cet exemple, les achats représentent le premier poste de dépenses. Vérifiez aussi les transactions encore sans catégorie pour compléter votre lecture.",
    previewTitle: "Répartition des dépenses", rows: [["Achats", "4 800 DH"], ["Services", "2 100 DH"], ["Transport", "650 DH"]], next: "Vérifier les transactions",
    benefits: [
      { title: "Réunissez vos mouvements", text: "Importez vos relevés bancaires et retrouvez vos transactions dans un même espace de travail." },
      { title: "Reliez les paiements aux factures", text: "Vérifiez les mouvements et leurs affectations pour mieux comprendre les encaissements et les décaissements." },
      { title: "Passez des lignes à la compréhension", text: "Interrogez l’assistant sur vos transactions et vos dépenses pour repérer les postes qui méritent votre attention." },
    ],
    questions: [
      { question: "Comment ajouter mes transactions ?", answer: "Vous pouvez importer un relevé depuis votre espace bancaire dans Mohasib. Vérifiez les mouvements importés avant de vous appuyer sur leur analyse." },
      { question: "L’assistant peut-il expliquer mes dépenses ?", answer: "Il peut consulter vos transactions et vos informations financières disponibles pour en proposer une synthèse. La précision dépend des données importées et de leur classement." },
    ],
  },
  {
    slug: "documents", label: "Documents", short: "Moins de papier. Des pièces bien rangées.",
    title: "Vos justificatifs ont enfin leur place.",
    description: "Centralisez vos factures d’achat et vos justificatifs, facilitez leur lecture et retrouvez-les dans vos archives. Pour comprendre une pièce, joignez-la à votre conversation avec Mohasib.",
    prompt: "Lis cette facture jointe et résume les informations à vérifier.",
    response: "Voici les informations à contrôler sur cette pièce : le fournisseur, la date, les montants et les mentions de TVA. Comparez-les au document original avant de les enregistrer.",
    previewTitle: "Pièce jointe · facture.pdf", rows: [["Fournisseur", "À vérifier sur la pièce"], ["Montants et TVA", "À comparer à l’original"], ["Étape suivante", "Vérifier et classer"]], next: "Retrouver vos pièces dans les archives",
    benefits: [
      { title: "Centralisez vos justificatifs", text: "Ajoutez vos documents dans votre espace au fil de l’eau pour éviter les pièces dispersées entre dossiers et boîtes mail." },
      { title: "Facilitez la lecture des pièces", text: "L’extraction des informations vous aide à préparer la saisie. Vous contrôlez les données avant de les utiliser." },
      { title: "Préparez un dossier plus complet", text: "Classez vos documents et vérifiez les justificatifs associés à vos opérations pour faciliter les échanges avec votre comptable." },
    ],
    questions: [
      { question: "Puis-je analyser un document avec l’assistant ?", answer: "Oui, vous pouvez joindre un document à votre conversation et demander de l’aide pour le lire ou le comprendre. Vérifiez toujours les informations extraites sur la pièce originale." },
      { question: "Où retrouver mes pièces ?", answer: "Les documents enregistrés dans votre espace sont accessibles depuis les sections de gestion documentaire et les archives. Joindre un fichier à une conversation ne remplace pas son classement dans votre dossier." },
    ],
  },
  {
    slug: "rapports-analyses", label: "Rapports & analyses", short: "Des chiffres clairs pour vos décisions.",
    title: "Comprenez votre activité, sans vous perdre dans les chiffres.",
    description: "Consultez vos indicateurs et demandez une synthèse à Mohasib. Revenus, dépenses, créances : partez d’une question pour identifier les points à approfondir.",
    prompt: "Fais un point sur mon activité et les éléments à surveiller ce mois-ci.",
    response: "Voici une lecture des données de cet exemple. Regardez les dépenses et les créances en attente ensemble pour préparer vos prochaines décisions.",
    previewTitle: "Synthèse de l’activité", rows: [["Facturation HT", "24 000 DH"], ["Dépenses", "7 550 DH"], ["Créances à suivre", "4 200 DH"]], next: "Approfondir les indicateurs",
    benefits: [
      { title: "Commencez par une question", text: "Demandez un résumé de votre activité ou concentrez-vous sur un sujet précis : facturation, dépenses ou créances clients." },
      { title: "Lisez vos indicateurs ensemble", text: "Votre tableau de bord et l’assistant s’appuient sur les informations de votre espace pour faciliter la lecture de votre activité." },
      { title: "Identifiez les points à vérifier", text: "Utilisez la synthèse pour orienter votre suivi, puis revenez aux factures et aux transactions avant de prendre une décision." },
    ],
    questions: [
      { question: "Sur quelles données repose la synthèse ?", answer: "L’assistant utilise les informations accessibles dans votre espace, notamment les factures, les transactions et les créances. Des données à jour rendent l’analyse plus utile." },
      { question: "Ces analyses remplacent-elles mes comptes annuels ?", answer: "Les synthèses servent au suivi quotidien de votre activité. Les documents comptables officiels et leur validation restent à préparer avec votre comptable." },
    ],
  },
];

export const assistantSolution: Solution = {
  slug: "assistant", label: "Assistant Mohasib", short: "Un seul assistant pour tout faire avancer.",
  title: "Votre gestion financière commence par une conversation.",
  description: "Préparez une facture, faites le point sur vos impayés ou comprenez vos dépenses. Décrivez votre besoin : Mohasib vous aide à avancer à partir des données de votre espace.",
  prompt: "Quelles sont mes priorités financières cette semaine ?",
  response: "Commençons par les créances clients et les mouvements récents. Vous pouvez ensuite me demander de préparer un brouillon de facture ou d’approfondir vos dépenses.",
  previewTitle: "Une conversation, plusieurs possibilités", rows: [["Créer", "Préparer une facture"], ["Comprendre", "Analyser les dépenses"], ["Suivre", "Vérifier les impayés"]], next: "Choisir la prochaine action",
  benefits: [
    { title: "Exprimez simplement votre besoin", text: "Posez votre question avec vos mots. Vous pouvez aussi joindre une pièce ou mentionner des éléments de votre espace pour préciser le contexte." },
    { title: "Reliez vos tâches du quotidien", text: "La facturation, le suivi des règlements et l’analyse financière partagent les données de votre espace. Votre conversation devient un point de départ commun." },
    { title: "Vérifiez, puis avancez", text: "Relisez les réponses et les brouillons proposés. Vous gardez la main pour compléter les informations et finaliser vos opérations." },
  ],
  questions: [
    { question: "Dois-je tout faire depuis la conversation ?", answer: "Vous choisissez votre façon de travailler. L’assistant vous aide à démarrer et à analyser ; les écrans de facturation, de suivi, de banque et d’archives restent accessibles directement." },
    { question: "Comment commencer ?", answer: "Créez votre compte, ajoutez vos premières données et ouvrez Assistant Mohasib. Posez une question précise ou demandez de l’aide pour préparer une facture. Les accès et limites dépendent de votre offre." },
  ],
};

const preAccountingSolution: Solution = {
  slug: "pre-comptabilite", label: "Pré-comptabilité", short: "Des dossiers clairs, prêts pour votre comptable.",
  title: "Préparez vos pièces. Facilitez le travail de votre comptable.",
  description: "Réunissez vos justificatifs, vérifiez vos transactions et préparez vos exports comptables. Un dossier organisé pour passer plus simplement le relais à votre comptable.",
  prompt: "Comment préparer mon dossier avant de le transmettre à mon comptable ?",
  response: "Rassemblez les pièces de la période, vérifiez les informations et les règlements, puis préparez les exports depuis votre espace. Voici une liste des éléments à contrôler.",
  previewTitle: "Préparation du dossier", rows: [["Justificatifs", "Réunir et classer"], ["Transactions", "Vérifier les affectations"], ["Exports comptables", "Choisir la période"]], next: "Préparer les exports dans votre espace",
  benefits: [
    { title: "Réunissez les bonnes pièces", text: "Centralisez vos factures et vos justificatifs pour préparer un dossier plus facile à consulter et à partager." },
    { title: "Vérifiez avant de transmettre", text: "Contrôlez les informations extraites, les mouvements bancaires et les règlements associés à vos factures." },
    { title: "Préparez vos exports", text: "Retrouvez les journaux, le grand livre et la balance au format Excel dans votre espace d’export, selon votre offre." },
  ],
  questions: [
    { question: "Quels exports sont disponibles ?", answer: "L’espace d’export propose notamment les journaux des ventes et des achats, le grand livre et la balance au format Excel. Leur accès dépend de votre offre." },
    { question: "Mon comptable garde-t-il un rôle dans la validation ?", answer: "Oui. Mohasib vous aide à organiser les pièces et à préparer les informations. Votre comptable les contrôle et valide le traitement comptable adapté à votre activité." },
  ],
};

export const allSolutions = [...solutions, assistantSolution, preAccountingSolution, ...businessServiceSolutions];
export function solutionPath(slug: string) { return `/solutions/${slug}`; }
