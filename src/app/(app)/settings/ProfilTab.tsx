"use client";

import { useState, useRef } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import toast from "react-hot-toast";
import { PASSWORD_REQUIREMENTS, validatePassword } from "@/lib/password-policy";
import { translateError } from "@/lib/errors";
import { Avatar } from "@astryxdesign/core/Avatar";
import { Button } from "@astryxdesign/core/Button";
import { Divider } from "@astryxdesign/core/Divider";
import { Heading } from "@astryxdesign/core/Heading";
import { Text } from "@astryxdesign/core/Text";
import { TextInput } from "@astryxdesign/core/TextInput";
import { VStack } from "@astryxdesign/core/VStack";

interface Props {
  onSaved?: () => void;
  userId: string;
  userEmail: string;
  profile: any;
}

export default function ProfilTab({ userId, userEmail, profile, onSaved }: Props) {
  const router = useRouter();
  const supabase = createClient();
  const avatarRef = useRef<HTMLInputElement>(null);
  const [saving, setSaving] = useState(false);
  const [savingPwd, setSavingPwd] = useState(false);
  const [uploading, setUploading] = useState(false);

  const fullName: string = profile?.full_name ?? "";
  const nameParts = fullName.split(" ");
  const [form, setForm] = useState({
    prenom: nameParts[0] ?? "",
    nom: nameParts.slice(1).join(" ") ?? "",
    phone: profile?.phone ?? "",
    role: profile?.role ?? "",
    avatar_url: profile?.avatar_url ?? "",
  });

  const [pwd, setPwd] = useState({ next: "", confirm: "" });

  const set = (k: string, v: any) => setForm(f => ({ ...f, [k]: v }));

  async function uploadAvatar(file: File) {
    if (file.size > 1024 * 1024) { toast.error("Image trop lourde (max 1MB)"); return; }
    const extensions: Record<string, string> = {
      "image/jpeg": "jpg",
      "image/png": "png",
    };
    const ext = extensions[file.type];
    if (!ext) { toast.error("Format non pris en charge (JPG ou PNG)"); return; }

    setUploading(true);
    const path = `${userId}/avatar.${ext}`;
    try {
      const { error: uploadError } = await supabase.storage
        .from("avatars")
        .upload(path, file, { upsert: true, contentType: file.type, cacheControl: "3600" });
      if (uploadError) throw uploadError;

      const { data } = supabase.storage.from("avatars").getPublicUrl(path);
      const publicUrl = `${data.publicUrl}?v=${Date.now()}`;
      const { error: profileError } = await supabase
        .from("users")
        .update({ avatar_url: publicUrl })
        .eq("id", userId);
      if (profileError) throw profileError;

      set("avatar_url", publicUrl);
      router.refresh();
      onSaved?.();
      toast.success("Avatar mis à jour");
    } catch (error) {
      console.error("Avatar upload failed:", error);
      toast.error(translateError(error));
    } finally {
      setUploading(false);
      if (avatarRef.current) avatarRef.current.value = "";
    }
  }

  async function saveProfil() {
    setSaving(true);
    try {
      const full_name = `${form.prenom} ${form.nom}`.trim();
      const { error: profileError } = await supabase
        .from("users")
        .update({ full_name, phone: form.phone, role: form.role })
        .eq("id", userId);
      if (profileError) throw profileError;

      router.refresh();
      onSaved?.();
      toast.success("Profil enregistré");
    } catch (error) {
      console.error("Profile save failed:", error);
      toast.error(translateError(error));
    } finally {
      setSaving(false);
    }
  }

  async function changePassword() {
    const passwordError = validatePassword(pwd.next);
    if (passwordError) { toast.error(passwordError); return; }
    if (pwd.next !== pwd.confirm) { toast.error("Les mots de passe ne correspondent pas"); return; }
    setSavingPwd(true);
    const { error } = await supabase.auth.updateUser({ password: pwd.next });
    setSavingPwd(false);
    if (error) toast.error(translateError(error));
    else { toast.success("Mot de passe modifié"); setPwd({ next: "", confirm: "" }); }
  }

  return (
    <VStack gap={8}>
      <VStack as="section" aria-labelledby="settings-profile-details" gap={4}>
        <Heading level={3} id="settings-profile-details">Profil</Heading>
        <Divider />
        <VStack gap={4} className="sm:flex-row sm:items-start">
          <VStack gap={2} className="shrink-0 items-start">
            <Avatar size={64} src={form.avatar_url || undefined} name={fullName || userEmail} tooltip={false} />
            <Button size="sm" variant="secondary" label={form.avatar_url ? "Changer la photo" : "Ajouter une photo"}
              isLoading={uploading} onClick={() => avatarRef.current?.click()} />
            <Text type="supporting">JPG ou PNG, 1 Mo maximum</Text>
            <input ref={avatarRef} type="file" accept="image/jpeg,image/png" className="hidden"
              onChange={event => {
                const file = event.target.files?.[0];
                if (file) void uploadAvatar(file);
              }} />
          </VStack>

          <VStack gap={3} className="min-w-0 flex-1">
            <VStack gap={3} className="sm:grid sm:grid-cols-2">
              <TextInput label="Prénom" value={form.prenom} onChange={value => set("prenom", value)} autoComplete="given-name" />
              <TextInput label="Nom" value={form.nom} onChange={value => set("nom", value)} autoComplete="family-name" />
              <TextInput label="Téléphone personnel" type="tel" value={form.phone} onChange={value => set("phone", value)} autoComplete="tel" />
              <TextInput label="Poste / Rôle" value={form.role} onChange={value => set("role", value)} autoComplete="organization-title" />
            </VStack>
            <VStack className="items-start sm:items-end">
              <Button size="sm" variant="primary" label="Enregistrer le profil" isLoading={saving} onClick={saveProfil} />
            </VStack>
          </VStack>
        </VStack>
      </VStack>

      <VStack as="section" aria-labelledby="settings-profile-security" gap={4}>
        <Heading level={3} id="settings-profile-security">Sécurité du compte</Heading>
        <Divider />
        <VStack gap={1}>
          <Text type="label">Email</Text>
          <Text as="p" type="body" color="secondary" className="break-words">{userEmail}</Text>
          <Text as="p" type="supporting">Pour changer votre email, contactez le support.</Text>
        </VStack>
        <VStack gap={4} className="border-t border-astryx-border pt-4 sm:flex-row sm:items-start sm:justify-between">
          <VStack gap={1} className="min-w-0">
            <Text type="label">Mot de passe</Text>
            <Text as="p" type="supporting">{PASSWORD_REQUIREMENTS}</Text>
          </VStack>
          <VStack gap={3} className="w-full sm:w-1/2 sm:max-w-xs sm:shrink-0">
            <TextInput label="Nouveau mot de passe" type="password" value={pwd.next} autoComplete="new-password"
              onChange={value => setPwd(current => ({ ...current, next: value }))} />
            <TextInput label="Confirmer le nouveau mot de passe" type="password" value={pwd.confirm} autoComplete="new-password"
              onChange={value => setPwd(current => ({ ...current, confirm: value }))} />
            <VStack className="items-start sm:items-end">
              <Button size="sm" label="Changer le mot de passe" isLoading={savingPwd} isDisabled={!pwd.next} onClick={changePassword} />
            </VStack>
          </VStack>
        </VStack>
      </VStack>
    </VStack>
  );
}
