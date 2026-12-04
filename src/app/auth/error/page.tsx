import Link from "next/link";
import { AlertTriangle } from "lucide-react";

export default function AuthErrorPage() {
  return (
    <div style={{
      minHeight: "100vh",
      backgroundColor: "#F5F5F0",
      display: "flex",
      alignItems: "center",
      justifyContent: "center",
      padding: "24px",
      fontFamily: "var(--font-jakarta), sans-serif",
    }}>
      <div style={{
        backgroundColor: "#FFFFFF",
        borderRadius: 8,
        padding: "40px 36px",
        maxWidth: 420,
        width: "100%",
        boxShadow: "0 2px 16px rgba(0,0,0,0.08)",
        textAlign: "center",
      }}>
        <AlertTriangle size={36} color="#D97706" style={{ margin: "0 auto 16px" }} aria-hidden="true" />

        <h1 style={{ fontSize: 20, fontWeight: 700, color: "#0D1526", margin: "0 0 10px" }}>
          Erreur de connexion
        </h1>

        <p style={{ fontSize: 14, color: "#6B7280", lineHeight: 1.6, margin: "0 0 28px" }}>
          La connexion n’a pas abouti. L’autorisation Google ou Microsoft a peut-être été annulée, ou votre lien de confirmation a expiré.
        </p>

        <div style={{
          backgroundColor: "#F9FAFB",
          borderRadius: 6,
          padding: "16px 20px",
          marginBottom: 28,
          textAlign: "left",
        }}>
          <p style={{ fontSize: 13, fontWeight: 600, color: "#374151", margin: "0 0 10px" }}>
            Solutions :
          </p>
          <ul style={{ fontSize: 13, color: "#6B7280", lineHeight: 1.8, margin: 0, paddingLeft: 18 }}>
            <li>Ouvrez le lien dans Chrome ou Firefox</li>
            <li>Ou désactivez les Shields Brave pour mohasibai.com</li>
            <li>Ou demandez un nouveau lien de confirmation</li>
          </ul>
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          <Link
            href="/connexion"
            style={{
              display: "block",
              padding: "12px",
              borderRadius: 5,
              border: "1px solid rgba(0,0,0,0.1)",
              color: "#0D1526",
              fontSize: 14,
              fontWeight: 500,
              textDecoration: "none",
            }}
          >
            Retour à la connexion
          </Link>
        </div>
      </div>
    </div>
  );
}
