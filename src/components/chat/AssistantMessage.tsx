"use client";

import { memo } from "react";
import Markdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import styles from "./AssistantMessage.module.css";

const components: Components = {
  a({ href, children }) {
    if (!href) return <span>{children}</span>;
    const external = /^https?:\/\//i.test(href);
    return <a href={href} target={external ? "_blank" : undefined} rel={external ? "noopener noreferrer" : undefined}>{children}</a>;
  },
  table({ children }) {
    return <div className={styles.tableScroll} role="region" aria-label="Tableau de la réponse" tabIndex={0}><table>{children}</table></div>;
  },
  // Answers are text and business references, not a channel for loading remote
  // images. Preserve an image's descriptive text without making a network call.
  img({ alt }) {
    return alt ? <span>{alt}</span> : null;
  },
};

function safeMessageUrl(url: string) {
  return /^(?:https?:\/\/|mailto:|\/(?!\/)|#)/i.test(url) ? url : "";
}

function AssistantMessage({ content }: { content: string }) {
  return (
    <div className={styles.answer}>
      <Markdown remarkPlugins={[remarkGfm]} components={components} urlTransform={safeMessageUrl} skipHtml>
        {content}
      </Markdown>
    </div>
  );
}

// Only the currently streaming answer needs to be parsed again on each update.
export default memo(AssistantMessage);
