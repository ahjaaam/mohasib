"use client";

import { useRef, useState, type ComponentProps } from "react";
import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { DateInput } from "@astryxdesign/core/DateInput";
import { HStack, VStack } from "@astryxdesign/core/Layout";
import { Text } from "@astryxdesign/core/Text";
import { TextInput } from "@astryxdesign/core/TextInput";
import { TextArea } from "@astryxdesign/core/TextArea";
import { TimeInput, type ISOTimeString } from "@astryxdesign/core/TimeInput";
import WorkspaceFormDrawer from "@/components/WorkspaceFormDrawer";
import { addCalendarEvent } from "./actions";
import { calendarEventInput } from "@/lib/calendar-events";
import toast from "react-hot-toast";

export default function CalendarEventDrawer({ date, onClose, onSaved }: { date: string; onClose: () => void; onSaved: (date: string) => void }) {
  const [value, setValue] = useState({ title: "", description: "", date: date as ComponentProps<typeof DateInput>["value"], startTime: undefined as ISOTimeString | undefined, endTime: undefined as ISOTimeString | undefined });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const id = useRef<string | null>(null);
  const busy = useRef(false);
  async function save() {
    if (busy.current) return;
    id.current ??= crypto.randomUUID();
    const parsed = calendarEventInput.safeParse({ ...value, startTime: value.startTime ?? null, endTime: value.endTime ?? null, id: id.current });
    if (!parsed.success) { setError("Ajoutez un titre et une date valides. Pour un événement avec horaire, renseignez un début et une fin après le début."); return; }
    busy.current = true;
    setSaving(true);
    setError("");
    try {
      const result = await addCalendarEvent(parsed.data);
      if ("error" in result) { setError(result.error!); return; }
      if (result.warning) toast.error(result.warning); else toast.success("Événement ajouté.");
      onSaved(parsed.data.date);
    } catch { setError("Impossible d’enregistrer l’événement. Réessayez."); }
    finally { busy.current = false; setSaving(false); }
  }
  return <WorkspaceFormDrawer title="Ajouter un événement" subtitle="Planifiez un rendez-vous ou un rappel" open saving={saving} onClose={onClose}>
    <VStack as="form" gap={4} padding={5} onSubmit={event => { event.preventDefault(); void save(); }}>
      <TextInput label="Titre" value={value.title} isRequired hasAutoFocus isDisabled={saving}
        onChange={title => setValue(current => ({ ...current, title }))} />
      <DateInput label="Date" value={value.date} isRequired isDisabled={saving}
        onChange={date => setValue(current => ({ ...current, date }))} />
      <HStack gap={3} wrap="wrap">
        <TimeInput label="Heure de début" isOptional hasClear value={value.startTime ?? undefined} isDisabled={saving}
          onChange={startTime => setValue(current => ({ ...current, startTime }))} />
        <TimeInput label="Heure de fin" isOptional hasClear value={value.endTime ?? undefined} isDisabled={saving}
          onChange={endTime => setValue(current => ({ ...current, endTime }))} />
      </HStack>
      <Text type="supporting">Heures du Maroc (Africa/Casablanca). Sans horaire, l’événement dure toute la journée.</Text>
      <TextArea label="Description" value={value.description} isOptional maxLength={4000} isDisabled={saving}
        onChange={description => setValue(current => ({ ...current, description }))} />
      {error && <Banner status="error" title={error} />}
      <HStack gap={2} hAlign="end">
        <Button label="Annuler" isDisabled={saving} onClick={onClose} />
        <Button label="Ajouter l’événement" variant="primary" type="submit" isLoading={saving} />
      </HStack>
    </VStack>
  </WorkspaceFormDrawer>;
}
