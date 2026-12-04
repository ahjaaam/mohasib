import { defineField, defineType } from "sanity";
import post from "./post";

export default defineType({
  ...post,
  name: "productUpdate",
  title: "Nouveauté produit",
  description: "Actualités, nouvelles fonctionnalités, améliorations et correctifs de Mohasib.",
  initialValue: () => ({ category: "nouveaute", publishedAt: new Date().toISOString() }),
  fields: post.fields.map((field) => {
    if (field.name === "category") return defineField({
      name: "category", title: "Type de mise à jour", type: "string",
      options: { list: [
        { title: "Nouvelle fonctionnalité", value: "nouveaute" },
        { title: "Amélioration", value: "amelioration" },
        { title: "Correctif", value: "correctif" },
        { title: "Annonce", value: "annonce" },
      ] },
      validation: (rule) => rule.required(),
    });
    if (field.name === "publishedAt") return defineField({
      name: "publishedAt", title: "Date de publication", type: "datetime",
      description: "L’annonce devient visible à partir de cette date, une fois publiée.",
      validation: (rule) => rule.required(),
    });
    return field;
  }),
});
