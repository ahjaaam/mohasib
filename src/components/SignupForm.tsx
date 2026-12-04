"use client";

import { useEffect, useRef, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { translateError } from "@/lib/errors";
import Link from "next/link";
import { useRouter } from "next/navigation";
import SidebarLogo from "@/components/SidebarLogo";
import authStyles from "@/app/auth/login/login.module.css";
import styles from "./SignupForm.module.css";
import { Eye, EyeOff, CheckCircle, Check, ArrowRight, ArrowLeft, X } from "lucide-react";
import { PASSWORD_MIN_LENGTH, PASSWORD_REQUIREMENTS, validatePassword } from "@/lib/password-policy";
import { INVOICING_URL, appUrl, marketingUrl } from "@/lib/public-urls";
import { SIGNUP_PLANS, signupPackage, packagePrice, type SignupPackage, type BillingPeriod } from "@/lib/signup-plans";
import { ONBOARDING_STEPS } from "@/lib/onboarding";
import { useOnboardingProgress } from "@/hooks/useOnboardingProgress";
import SocialAuthButtons from "@/components/SocialAuthButtons";

type AccountMode = "full" | "invoicing";

const NEED_OPTIONS = [
  "Facturation et devis",
  "Achats et OCR",
  "Suivi des échéances",
  "Transactions bancaires",
  "Analyses et synthèses IA",
  "Collecte des documents par e-mail",
  "Archivage et exports",
];

export default function SignupForm({ socialProfile }: { socialProfile?: { email: string; fullName: string } }) {
  const [step, setStep] = useState(1);
  const router = useRouter();
  const headingRef = useRef<HTMLHeadingElement>(null);
  const [selectedPackage, setSelectedPackage] = useState<SignupPackage>("essentiel");
  const [packageChosen, setPackageChosen] = useState(false);
  const [billing, setBilling] = useState<BillingPeriod>("monthly");
  const [invitationLoading, setInvitationLoading] = useState(false);
  const [invitationError, setInvitationError] = useState(false);
  const userType = "entrepreneur";
  const [accountMode, setAccountMode] = useState<AccountMode>("full");
  const [form, setForm] = useState({
    full_name: socialProfile?.fullName ?? "",
    company: "",
    phone: "",
    email: socialProfile?.email ?? "",
    password: "",
    role: "",
    organization_size: "",
    monthly_volume: "",
    needs: [] as string[],
    other_need: "",
  });
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPwd, setShowPwd] = useState(false);
  const [showConfirmPwd, setShowConfirmPwd] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);
  const [invitationToken, setInvitationToken] = useState<string | null>(null);
  const supabase = createClient();

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const token = socialProfile ? null : params.get("invitation");
    const chosen = signupPackage(params.get("plan"));
    const invoicing = params.get("mode") === "invoicing" || window.location.host === new URL(INVOICING_URL).host;
    setSelectedPackage(chosen ?? (invoicing ? "free" : "essentiel"));
    setPackageChosen(!!chosen || invoicing);
    setAccountMode((chosen === "free" || (!chosen && invoicing)) ? "invoicing" : "full");
    setBilling(params.get("billing") === "yearly" ? "yearly" : "monthly");
    const phone = params.get("phone");
    if (phone) setForm(current => ({ ...current, phone }));
    if (!token) return;
    setInvitationToken(token);
    setInvitationLoading(true);
    setStep(1);
    let cancelled = false;
    fetch(`/api/invitations/${encodeURIComponent(token)}`)
      .then(async response => {
        if (!response.ok) throw new Error("Invitation invalide");
        return response.json();
      })
      .then(data => {
        if (cancelled) return;
        if (!data.email) throw new Error("Invitation invalide");
        setForm(current => ({ ...current, email: data.email }));
      })
      .catch(() => { if (!cancelled) setInvitationError(true); })
      .finally(() => { if (!cancelled) setInvitationLoading(false); });
    return () => { cancelled = true; };
  }, [socialProfile]);

  useEffect(() => { headingRef.current?.focus(); }, [step]);

  function moveTo(next: number) {
    if (next >= 2) setPackageChosen(true);
    setError(null);
    setStep(next);
  }

  const packageNeeds = selectedPackage === "essentiel" ? NEED_OPTIONS.filter(need => !["Transactions bancaires", "Collecte des documents par e-mail", "Archivage et exports"].includes(need)) : NEED_OPTIONS;
  const profile = { full_name: form.full_name, company: form.company, phone: form.phone.trim(),
    role: form.role, organization_size: form.organization_size, monthly_volume: form.monthly_volume,
    needs: form.needs, other_need: form.other_need.trim(), user_type: userType, account_mode: accountMode,
    requested_package: selectedPackage, billing_period: billing,
    ...(accountMode === "invoicing" ? {
      role: "Entrepreneur / indépendant", organization_size: "1", monthly_volume: "Moins de 20",
      needs: ["Facturation et devis"], other_need: "",
    } : {}),
  };

  const trackingSnapshot = JSON.stringify({ ...profile, email: form.email.trim(), step,
    requested_package: packageChosen ? selectedPackage : null });
  const { saveProgress, saveFailed, getAttempt } = useOnboardingProgress(trackingSnapshot, !invitationToken && !success);

  async function handleSignup(e: React.FormEvent) {
    e.preventDefault();
    if (loading) return;
    setError(null);
    const passwordError = validatePassword(form.password);
    if ((step === 1 || invitationToken) && !socialProfile && passwordError) {
      setLoading(false);
      setError(passwordError);
      return;
    }
    if ((step === 1 || invitationToken) && !socialProfile && form.password !== confirmPassword) {
      setLoading(false);
      setError("Les mots de passe ne correspondent pas.");
      return;
    }
    if (!form.phone.trim()) {
      setLoading(false);
      setError("Le numéro de téléphone est obligatoire.");
      return;
    }
    if (!invitationToken && step < 3) {
      void saveProgress();
      moveTo(step + 1);
      return;
    }
    if (!invitationToken && accountMode === "full" && (!form.role || !form.organization_size || !form.monthly_volume || form.needs.length === 0)) {
      setLoading(false);
      setError("Complétez les informations sur votre activité et sélectionnez au moins un besoin.");
      return;
    }
    if (!invitationToken && accountMode === "full" && form.needs.includes("Autre") && !form.other_need.trim()) {
      setLoading(false);
      setError("Précisez votre autre besoin.");
      return;
    }

    setLoading(true);
    try {
    if (socialProfile) {
      try {
        const response = await fetch("/api/auth/complete", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ...profile, onboarding_attempt_id: getAttempt().id }),
        });
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || "Impossible d’enregistrer votre profil.");
        await saveProgress(true);
        window.location.href = result.redirectTo;
      } catch (error) {
        setError(error instanceof Error ? error.message : "Impossible d’enregistrer votre profil.");
        setLoading(false);
      }
      return;
    }

    if (invitationToken) {
      const response = await fetch(`/api/invitations/${invitationToken}/signup`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ full_name: form.full_name, phone: form.phone, password: form.password }),
      });
      const result = await response.json();
      if (!response.ok) {
        setLoading(false);
        setError(result.message || "Impossible de créer le compte Collaborateur.");
        return;
      }
      const signedIn = await supabase.auth.signInWithPassword({ email: result.email, password: form.password });
      setLoading(false);
      if (signedIn.error) {
        setError("Compte créé. Connectez-vous avec votre adresse e-mail et votre mot de passe.");
        return;
      }
      window.location.href = result.redirect;
      return;
    }

    const email = form.email.trim().toLowerCase();
    const { data, error: err } = await supabase.auth.signUp({
      email,
      password: form.password,
      options: {
        emailRedirectTo: `${window.location.origin}/auth/callback`,
        data: {
          ...profile,
          onboarding_attempt_id: getAttempt().id,
          full_name: form.full_name,
          company: form.company,
          phone: form.phone.trim(),
          user_type: userType,
          account_mode: accountMode,
          requested_plan: accountMode === "invoicing" ? "free" : "trial",
          other_need: profile.other_need.trim(),
          invitation_token: invitationToken,
        },
      },
    });

    setLoading(false);
    if (err) {
      setError(translateError(err));
    } else if (data.user && (data.user.identities?.length ?? 0) === 0) {
      setError("Un compte existe déjà avec cette adresse e-mail. Connectez-vous ou réinitialisez votre mot de passe.");
    } else {
      await saveProgress(true);
      if (data.session) {
        await supabase.auth.signOut();
        router.replace("/en-attente");
        router.refresh();
        return;
      }
      setSuccess(true);
    }
    } catch {
      setError("Connexion indisponible. Réessayez dans un instant.");
      setLoading(false);
    }

  }

  const steps = invitationToken ? ["Présentez-vous"] : ONBOARDING_STEPS;
  const progressStep = step - 1;
  const titles = ["", "Faisons connaissance", "Trouvons votre formule", "Parlez-nous de votre activité"];
  const label = selectedPackage === "custom" ? "Sur mesure" : SIGNUP_PLANS.find(plan => plan.id === selectedPackage)?.name;

  return (
    <main className={`${authStyles.page} ${styles.page}`}>
      <section className={authStyles.loginPanel} aria-label="Inscription Mohasib">
        <header className={authStyles.header}>
          <SidebarLogo href={marketingUrl("/")} color="#C8924A" ariaLabel="Mohasib — Accueil" className="w-fit focus-visible:!outline-[#C8924A]" />
          <a href={marketingUrl("/")} className={authStyles.closeLink} aria-label="Fermer et revenir à l’accueil"><X size={22} aria-hidden="true" /></a>
        </header>
        <div className={`${authStyles.formArea} ${styles.formArea} ${step === 2 && !invitationToken ? styles.packageArea : ""}`}>
          <nav aria-label="Progression de l’inscription" className="mb-8">
            <div className="mb-3 flex justify-between text-xs text-gray-500"><span>{success ? "Inscription envoyée" : `Étape ${progressStep + 1} sur ${steps.length}`}</span><span>{success ? "100" : Math.round((progressStep + 1) / steps.length * 100)} %</span></div>
            <div role="progressbar" aria-label="Progression de l’inscription" aria-valuemin={0} aria-valuemax={steps.length} aria-valuenow={success ? steps.length : progressStep + 1} className="h-1.5 overflow-hidden rounded-full bg-gray-100">
              <div className="h-full rounded-full bg-[#C8924A] transition-all duration-300 motion-reduce:transition-none" style={{ width: `${success ? 100 : (progressStep + 1) / steps.length * 100}%` }} />
            </div>
            <ol className="mt-3 flex justify-between gap-2">{steps.map((name, index) => <li key={name} aria-current={!success && index === progressStep ? "step" : undefined} className={`flex items-center gap-1 text-[11px] sm:text-xs ${index <= progressStep ? "font-semibold text-[#C8924A]" : "text-gray-400"}`}>
              {success || index < progressStep ? <Check size={12} aria-hidden="true" /> : <span>{index + 1}.</span>}{name}
            </li>)}</ol>
          </nav>
          {success ? <div className="py-5 text-center" role="status">
            <CheckCircle size={44} className="mx-auto mb-4 text-green-600" />
            <h1 className="text-xl font-medium text-navy">Vérifiez votre adresse e-mail</h1>
            <p className="mt-3 text-sm text-gray-600">Un lien de confirmation a été envoyé à <strong>{form.email}</strong>. Vérifiez aussi vos courriers indésirables.</p>
            <p className="mt-3 text-sm text-gray-600">Après confirmation, notre équipe examinera votre demande et vous contactera pour l’activation.</p>
            <p className="mt-5 rounded-lg bg-[#FAF9F6] p-4 text-sm">Formule {label} · {packagePrice(selectedPackage, billing)}</p>
            <Link href={appUrl("/connexion")} className="mt-6 inline-block text-sm font-semibold text-[#C8924A]">Aller à la connexion →</Link>
          </div> : <>
          <p className="mb-2 text-xs text-[#C8924A]">{step === 1 ? "Votre prochain chapitre commence ici" : step === 2 ? `${form.full_name.trim().split(/\s+/)[0] || "Bienvenue"}, avançons ensemble` : "Votre espace prend forme"}</p>
          <h1 ref={headingRef} tabIndex={-1} className="text-xl font-medium text-navy outline-none">{titles[step]}</h1>
          <p className="mb-6 mt-2 text-sm text-gray-500">{step === 1 ? "Bienvenue chez Mohasib. Commençons par vous." : step === 2 ? "Un premier pas ou de grandes ambitions : il y a une formule pour vous." : "Juste ce qu’il faut pour préparer un espace à votre image."} {step === 1 && !socialProfile && <Link href={appUrl("/connexion")} className="font-medium text-[#C8924A]">Se connecter</Link>}</p>
          {!invitationToken && step === 3 && <div className="mb-6 flex items-center justify-between gap-3 rounded-lg border border-[#C8924A]/20 bg-[#C8924A]/5 p-3 text-xs"><div><strong>{label}</strong><p className="mt-1 text-gray-600">{packagePrice(selectedPackage, billing)}</p></div><button type="button" disabled={loading} onClick={() => moveTo(2)} className="font-semibold text-[#C8924A] underline">Modifier</button></div>}
          {invitationLoading ? <p role="status" className="py-8 text-sm text-gray-500">Vérification de votre invitation…</p> : invitationError ? <p role="alert" className="py-8 text-sm text-red-600">Cette invitation est invalide ou a expiré. Demandez un nouveau lien à votre administrateur.</p> :
          <form onSubmit={handleSignup} className="space-y-4">
            {step === 2 && <>
              <div className="flex gap-2 rounded-lg bg-gray-100 p-1" role="group" aria-label="Période de facturation">{(["monthly", "yearly"] as const).map(period => <button key={period} type="button" aria-pressed={billing === period} onClick={() => setBilling(period)} className={`flex-1 rounded-md px-3 py-2 text-sm ${billing === period ? "bg-white font-semibold shadow-sm" : "text-gray-500"}`}>{period === "monthly" ? "Mensuel" : "Annuel · −20 %"}</button>)}</div>
              <fieldset className="space-y-3"><legend className="sr-only">Votre formule</legend>
                {[...SIGNUP_PLANS, { id: "custom" as const, name: "Sur mesure", description: "Une offre adaptée à votre organisation.", features: ["Volumes et utilisateurs au choix", "Accompagnement personnalisé"] }].map(plan => <label key={plan.id} className={`block cursor-pointer rounded-lg border p-4 ${selectedPackage === plan.id ? "border-[#C8924A] bg-[#C8924A]/5" : "border-gray-100 hover:border-gray-300"}`}>
                  <span className="flex items-center gap-3"><input type="radio" name="package" value={plan.id} checked={selectedPackage === plan.id} onChange={() => { setSelectedPackage(plan.id); setPackageChosen(true); setAccountMode(plan.id === "free" ? "invoicing" : "full"); }} className="accent-[#C8924A]" /><strong className="text-sm text-navy">{plan.name}</strong></span>
                  <span className="mt-2 block text-sm font-medium">{packagePrice(plan.id, billing)}</span>
                  <span className="mt-1 block text-xs text-gray-500">{plan.description}</span>
                  {selectedPackage === plan.id && <ul className="mt-3 grid gap-1 text-xs text-gray-600 sm:grid-cols-2">{plan.features.map(feature => <li key={feature} className="flex items-start gap-1.5"><Check size={13} className="shrink-0 text-[#C8924A]" aria-hidden="true" />{feature}</li>)}</ul>}
                </label>)}
              </fieldset>
              <p className="text-xs leading-relaxed text-gray-500">Aucun paiement à cette étape. L’activation est soumise à validation par notre équipe. Les modalités de votre offre seront confirmées avec vous.</p>
            </>}
            {step === 1 && <>
              {!socialProfile && !invitationToken && <SocialAuthButtons userType={userType} accountMode={accountMode} selectedPackage={selectedPackage} billing={billing} disabled={loading} />}
            <div>
              <label htmlFor="signup-full-name" className="label">Nom complet</label>
              <input id="signup-full-name" autoComplete="name" className="input" placeholder="Prénom Nom" required
                value={form.full_name}
                onChange={(e) => setForm((f) => ({ ...f, full_name: e.target.value }))} />
            </div>
            <div>
              <label htmlFor="signup-phone" className="label">Numéro de téléphone</label>
              <input id="signup-phone" type="tel" className="input" placeholder="+212 6 12 34 56 78" required
                autoComplete="tel"
                value={form.phone}
                onChange={(e) => setForm((f) => ({ ...f, phone: e.target.value }))} />
            </div>
            <div>
              <label htmlFor="signup-email" className="label">Adresse e-mail</label>
              <input id="signup-email" autoComplete="email" type="email" className="input" placeholder="vous@exemple.ma" required readOnly={!!invitationToken || !!socialProfile}
                value={form.email}
                onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))} />
            </div>
            {!socialProfile && <><div>
              <label htmlFor="signup-password" className="label">Mot de passe</label>
              <div className="relative">
                <input id="signup-password" autoComplete="new-password" type={showPwd ? "text" : "password"} className="input pr-10"
                  placeholder={PASSWORD_REQUIREMENTS} required minLength={PASSWORD_MIN_LENGTH}
                  value={form.password}
                  onChange={(e) => setForm((f) => ({ ...f, password: e.target.value }))} />
                <button type="button"
                  aria-label={showPwd ? "Masquer le mot de passe" : "Afficher le mot de passe"}
                  onClick={() => setShowPwd(!showPwd)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600">
                  {showPwd ? <EyeOff size={15} /> : <Eye size={15} />}
                </button>
              </div>
            </div>
            <div>
              <label htmlFor="signup-confirm-password" className="label">Confirmer le mot de passe</label>
              <div className="relative">
                <input id="signup-confirm-password" autoComplete="new-password" type={showConfirmPwd ? "text" : "password"} className="input pr-10"
                  placeholder="••••••••" required minLength={PASSWORD_MIN_LENGTH}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)} />
                <button type="button"
                  aria-label={showConfirmPwd ? "Masquer le mot de passe" : "Afficher le mot de passe"}
                  onClick={() => setShowConfirmPwd(!showConfirmPwd)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600">
                  {showConfirmPwd ? <EyeOff size={15} /> : <Eye size={15} />}
                </button>
              </div>
              {confirmPassword.length > 0 && confirmPassword !== form.password && (
                <p className="text-xs text-red-500 mt-1">Les mots de passe ne correspondent pas.</p>
              )}
            </div>

            </>}

              <p className="text-xs leading-relaxed text-gray-400">Nous enregistrons vos coordonnées et votre progression pour vous accompagner, même si vous terminez plus tard. <Link href="/confidentialite" className="underline">En savoir plus</Link></p>
            </>}
            {step === 3 && <>
              <div className={styles.welcomeNote}>Dernière étape{form.full_name.trim() ? `, ${form.full_name.trim().split(/\s+/)[0]}` : ""} ! {accountMode === "invoicing" ? "Le nom de votre entreprise suffit pour commencer à facturer." : "Personnalisons votre espace pour les tâches qui comptent pour vous."}</div>
            {!invitationToken && <div>
              <label htmlFor="signup-company" className="label">
                Entreprise
              </label>
              <input id="signup-company" autoComplete="organization" className="input"
                placeholder="Ma Société SARL"
                value={form.company}
                onChange={(e) => setForm((f) => ({ ...f, company: e.target.value }))} />
            </div>}
            {!invitationToken && accountMode === "full" && <>
              <div>
                <label htmlFor="signup-role" className="label">Votre rôle</label>
                <select id="signup-role" className="input" required value={form.role}
                  onChange={(e) => setForm((f) => ({ ...f, role: e.target.value }))}>
                  <option value="">Sélectionnez votre rôle</option>
                  {["Entrepreneur / indépendant", "Dirigeant de TPE/PME", "Comptable", "Responsable administratif et financier", "Autre"].map((role) => <option key={role} value={role}>{role}</option>)}
                </select>
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label htmlFor="signup-size" className="label">
                    Taille de l’entreprise
                  </label>
                  <select id="signup-size" className="input" required value={form.organization_size}
                    onChange={(e) => setForm((f) => ({ ...f, organization_size: e.target.value }))}>
                    <option value="">Sélectionnez</option>
                    {["1", "2–5", "6–10", "11–25", "Plus de 25"].map((size) => <option key={size} value={size}>{size}</option>)}
                  </select>
                </div>
                <div>
                  <label htmlFor="signup-volume" className="label">
                    Documents par mois
                  </label>
                  <select id="signup-volume" className="input" required value={form.monthly_volume}
                    onChange={(e) => setForm((f) => ({ ...f, monthly_volume: e.target.value }))}>
                    <option value="">Sélectionnez</option>
                    {["Moins de 20", "20–50", "51–100", "101–300", "Plus de 300"].map((volume) => <option key={volume} value={volume}>{volume}</option>)}
                  </select>
                </div>
              </div>
              <fieldset>
                <legend className="label">Quels sont vos principaux besoins ?</legend>
                <div className="grid gap-2 rounded-lg border border-black/10 bg-white p-3 sm:grid-cols-2">
                  {packageNeeds.map((need) => (
                    <label key={need} className="flex cursor-pointer items-center gap-2 text-[12px] text-[#374151]">
                      <input
                        type="checkbox"
                        checked={form.needs.includes(need)}
                        onChange={(event) => setForm((current) => ({
                          ...current,
                          needs: event.target.checked
                            ? [...current.needs, need]
                            : current.needs.filter((item) => item !== need),
                        }))}
                        className="accent-[#C8924A]"
                      />
                      {need}
                    </label>
                  ))}
                  <label className="flex cursor-pointer items-center gap-2 text-[12px] text-[#374151]">
                    <input
                      type="checkbox"
                      checked={form.needs.includes("Autre")}
                      onChange={(event) => setForm((current) => ({
                        ...current,
                        needs: event.target.checked
                          ? [...current.needs, "Autre"]
                          : current.needs.filter((item) => item !== "Autre"),
                        other_need: event.target.checked ? current.other_need : "",
                      }))}
                      className="accent-[#C8924A]"
                    />
                    Autre
                  </label>
                </div>
                {form.needs.includes("Autre") && (
                  <input
                    aria-label="Précisez votre besoin"
                    className="input mt-2"
                    placeholder={selectedPackage === "custom" ? "Vos volumes, votre équipe, vos besoins particuliers…" : "Décrivez votre besoin"}
                    required
                    value={form.other_need}
                    onChange={(event) => setForm((current) => ({ ...current, other_need: event.target.value }))}
                  />
                )}
              </fieldset>
            </>}
              {!invitationToken && <p className="rounded-lg bg-[#FAF9F6] p-3 text-xs leading-relaxed text-gray-600">{socialProfile ? "Après l’envoi, notre équipe examinera votre demande et vous contactera pour activer votre accès." : "Confirmez votre adresse e-mail après l’inscription. Notre équipe examinera ensuite votre demande et vous contactera pour activer votre accès."} Aucun paiement ne sera prélevé à cette étape.</p>}
              <p className="text-xs text-gray-400">En terminant votre inscription, vous acceptez nos <Link href="/cgu" className="text-[#C8924A] underline">CGU</Link> et notre <Link href="/confidentialite" className="text-[#C8924A] underline">politique de confidentialité</Link>.</p>
            </>}
            {saveFailed && !invitationToken && <p role="status" className="text-xs text-gray-500">La sauvegarde de votre progression est momentanément indisponible. <button type="button" onClick={() => void saveProgress()} className="underline">Réessayer</button></p>}
            {error && <p role="alert" className="rounded-lg border border-red-100 bg-red-50 p-3 text-xs text-red-600">{error}</p>}
            <div className="flex gap-3 pt-3">
              {!invitationToken && step > 1 && <button type="button" disabled={loading} onClick={() => moveTo(step - 1)} className="flex items-center gap-1 rounded-lg border border-black/10 px-4 py-3 text-sm disabled:opacity-50"><ArrowLeft size={15} />Retour</button>}
              <button type="submit" disabled={loading} className="flex flex-1 items-center justify-center gap-2 rounded-lg bg-[#C8924A] px-4 py-3 text-sm font-medium text-white hover:bg-[#b98038] disabled:opacity-50">{loading ? "Enregistrement…" : !invitationToken && step < 3 ? (step === 1 ? "Trouver ma formule" : "Personnaliser mon espace") : socialProfile ? "Terminer mon inscription" : invitationToken ? "Créer mon accès" : "Créer mon compte"}{!invitationToken && step < 3 && <ArrowRight size={15} />}</button>
            </div>
          </form>}
          </>}
        </div>
        <footer className={authStyles.footer}>
          <div className="flex justify-center gap-4 text-xs text-gray-400"><Link href="/cgu" className="hover:underline">CGU</Link><Link href="/confidentialite" className="hover:underline">Confidentialité</Link></div>
          <p className="mt-2 text-[11px] text-gray-300">© 2026 Mohasib AI</p>
        </footer>
      </section>
    </main>
  );
}
