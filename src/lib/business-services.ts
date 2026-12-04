import type { Solution } from "./solutions";

export const businessServiceSolutions: Solution[] = [
  {
    slug: "creation-entreprise", label: "Création d’entreprise", short: "Donnez un cadre à votre projet entrepreneurial.",
    title: "Votre projet prend forme. Préparez la suite avec nous.",
    description: "Vous souhaitez lancer votre entreprise ? Présentez-nous votre projet pour échanger sur vos besoins de création et préparer votre future gestion avec Mohasib.",
    prompt: "Je souhaite créer mon entreprise et organiser ma facturation dès le démarrage. Pouvons-nous parler de mon projet ?",
    response: "Notre équipe échange avec vous pour préciser votre projet et les prochaines étapes à envisager.",
    previewTitle: "Votre projet de création", rows: [["Projet", "Présenter votre activité"], ["Besoins", "Définir l’accompagnement"], ["Démarrage", "Préparer votre gestion"]], next: "Parlons de votre projet",
    benefits: [
      { title: "Présentez votre future activité", text: "Expliquez votre projet, votre calendrier et vos priorités. Ce premier échange permet de comprendre votre situation et l’accompagnement recherché." },
      { title: "Clarifiez vos besoins de démarrage", text: "Faites le point avec notre équipe sur les sujets à préparer et les interlocuteurs à mobiliser. Le périmètre et les conditions de l’accompagnement sont définis ensemble." },
      { title: "Préparez votre gestion quotidienne", text: "Anticipez votre organisation : premiers clients, devis, factures, dépenses et classement des justificatifs. Une fois votre activité lancée, retrouvez ces outils dans Mohasib selon votre offre." },
    ],
    questions: [
      { question: "Comment démarrer la discussion ?", answer: "Utilisez le formulaire de demande de démo ou contactez notre équipe. Présentez votre activité envisagée et précisez que votre demande concerne la création d’entreprise." },
      { question: "Quels sont les tarifs et les délais ?", answer: "Ils sont à préciser avec notre équipe en fonction de votre projet et du périmètre de l’accompagnement. Une demande de contact ne constitue pas une commande." },
    ],
  },
  {
    slug: "domiciliation", label: "Domiciliation", short: "Une adresse professionnelle pour votre activité.",
    title: "Préparez l’adresse professionnelle de votre entreprise.",
    description: "Vous cherchez une solution de domiciliation ? Échangez avec notre équipe pour préciser la localisation souhaitée, votre activité et les services dont vous avez besoin.",
    prompt: "Je recherche une domiciliation pour mon entreprise. Je souhaite connaître les disponibilités et les conditions proposées.",
    response: "Notre équipe vous aide à préciser votre demande et à étudier les possibilités adaptées à votre projet.",
    previewTitle: "Votre besoin de domiciliation", rows: [["Localisation", "Préciser la ville souhaitée"], ["Activité", "Présenter votre entreprise"], ["Services", "Définir vos besoins"]], next: "Étudier votre demande",
    benefits: [
      { title: "Précisez votre localisation", text: "Indiquez la ville ou le secteur recherché pour votre adresse professionnelle. Notre équipe pourra échanger avec vous sur les possibilités et disponibilités." },
      { title: "Définissez les services attendus", text: "Présentez vos besoins concernant l’adresse, le courrier et les éventuels services complémentaires. Les prestations incluses et leurs conditions sont à confirmer lors de votre échange." },
      { title: "Organisez la suite de votre activité", text: "Rassemblez les informations de votre entreprise et préparez votre gestion quotidienne : facturation, suivi des paiements et conservation de vos justificatifs dans Mohasib." },
    ],
    questions: [
      { question: "Dans quelles villes la domiciliation est-elle proposée ?", answer: "Contactez notre équipe en indiquant la ville recherchée. Les disponibilités et les adresses proposées vous seront confirmées pendant l’échange." },
      { question: "Comment connaître le tarif et les services inclus ?", answer: "Présentez votre activité et vos besoins. Notre équipe précisera avec vous les prestations, les conditions et la tarification applicables à votre demande." },
    ],
  },
];
