# Mohasib Content Studio

Local Studio schema lives in this folder.

Run from the project root:

```bash
npm run sanity:dev
```

Deploy Studio:

```bash
npm run sanity:deploy
```

Deploy schema:

```bash
npm run sanity:schema
```

## Publish product news

Create a **Nouveauté produit** document in Studio for `/nouveautes`.
Choose a type (new feature, improvement, fix, or announcement), add the title,
URL slug, summary, publication date, and content, then publish. Cover images
and SEO fields are optional. Drafts and future-dated updates stay off the public
feed. The page refreshes every 60 seconds.

After changing the schema, deploy the Studio and schema with the commands above
to make the new content type available in the hosted editor. Existing blog
articles remain available at their original URLs; the old landing pages
`/blog` and `/ressources/blog` redirect to `/nouveautes`.

For immediate refreshes, configure the existing Sanity webhook to include
`productUpdate` documents alongside `post` and `guide`, sending the document
`_type` and `slug` to `/api/revalidate` with `SANITY_REVALIDATE_SECRET` in the
`x-sanity-secret` header. The 60-second refresh also works without this webhook.
