"use client";

import { useRef, useState, useTransition, type ComponentProps } from "react";
import Link from "next/link";
import { ListTodo, ArrowUpRight } from "lucide-react";
import { Button } from "@astryxdesign/core/Button";
import { CheckboxInput } from "@astryxdesign/core/CheckboxInput";
import { DateInput } from "@astryxdesign/core/DateInput";
import { Drawer, DrawerHeader } from "@astryxdesign/core/Drawer";
import { Layout, LayoutContent, HStack, VStack } from "@astryxdesign/core/Layout";
import { Heading, Text } from "@astryxdesign/core/Text";
import { TextInput } from "@astryxdesign/core/TextInput";
import { TextArea } from "@astryxdesign/core/TextArea";
import { taskInput, type DashboardTask, type SuggestedTaskGroup } from "@/lib/dashboard-tasks";
import { addDashboardTask, setDashboardTaskCompleted } from "./task-actions";

const dateFormat = new Intl.DateTimeFormat("fr-MA", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

export default function DashboardTasks({ tasks, groups, referenceDate }: {
  tasks: DashboardTask[] | null;
  groups: SuggestedTaskGroup[];
  referenceDate: string;
}) {
  const [open, setOpen] = useState(false);
  const [showCompleted, setShowCompleted] = useState(false);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [dueDate, setDueDate] = useState<ComponentProps<typeof DateInput>["value"]>();
  const [error, setError] = useState("");
  const [formError, setFormError] = useState("");
  const [pending, startTransition] = useTransition();
  const requestId = useRef<string | null>(null);
  const busy = useRef(false);
  const visibleTasks = (tasks ?? []).filter(task => showCompleted || !task.completed_at);
  const completedCount = (tasks ?? []).filter(task => task.completed_at).length;

  function createTask() {
    if (busy.current) return;
    const id = requestId;
    id.current ??= crypto.randomUUID();
    const input = taskInput.safeParse({ id: id.current, title, description, due_date: dueDate ?? null });
    const report = setFormError;
    if (!input.success) { report("Ajoutez un nom de 1 à 160 caractères, une description de 4 000 caractères maximum et une date valide."); return; }
    busy.current = true;
    report("");
    startTransition(async () => {
      try {
        const result = await addDashboardTask(input.data);
        if (result.error) { report(result.error); return; }
        id.current = null;
        setOpen(false); setTitle(""); setDescription(""); setDueDate(undefined);
      } catch { report("Impossible d’enregistrer la tâche. Réessayez."); }
      finally { busy.current = false; }
    });
  }

  function completeTask(task: DashboardTask) {
    if (busy.current) return;
    busy.current = true;
    setError("");
    startTransition(async () => {
      try {
        const result = await setDashboardTaskCompleted(task.id, !task.completed_at);
        if (result.error) setError(result.error);
      } catch { setError("Impossible de modifier la tâche. Réessayez."); }
      finally { busy.current = false; }
    });
  }

  return <>
    <VStack as="section" aria-labelledby="dashboard-tasks" gap={2}>
      <HStack gap={2} hAlign="between" vAlign="center">
        <HStack gap={2} vAlign="center">
          <ListTodo size={14} aria-hidden="true" className="text-astryx-secondary" />
          <h2 id="dashboard-tasks" className="text-xs font-medium text-astryx-secondary">Tâches</h2>
        </HStack>
        <Button label="Nouvelle tâche" variant="primary" size="sm" onClick={() => { setFormError(""); setOpen(true); }} />
      </HStack>
      {error && <Text role="alert" className="text-xs text-calendar-red-text">{error}</Text>}
      <VStack as="ul" gap={0} className="max-h-40 overflow-y-auto divide-y divide-astryx-border">
        {visibleTasks.map(task => <HStack as="li" key={task.id} gap={2} paddingBlock={2} vAlign="center">
          <CheckboxInput label={task.completed_at ? `Rouvrir : ${task.title}` : `Terminer : ${task.title}`} isLabelHidden size="sm"
            value={Boolean(task.completed_at)} isDisabled={pending} onChange={() => completeTask(task)} />
          <VStack gap={0} className="min-w-0 flex-1">
            <Text type="supporting" color="primary" maxLines={1} className={`text-xs ${task.completed_at ? "line-through" : ""}`}>{task.title}</Text>
            <Text type="supporting" maxLines={1} className="text-xs">{task.description || "Tâche personnelle"}</Text>
          </VStack>
          {task.due_date && <time dateTime={task.due_date} className={`shrink-0 text-xs ${!task.completed_at && task.due_date < referenceDate ? "text-calendar-red-text" : "text-astryx-secondary"}`}>
            {dateFormat.format(new Date(task.due_date))}
          </time>}
        </HStack>)}
        {groups.flatMap(group => group.items.map(item => <VStack as="li" key={`${group.title}-${item.id}`}>
          <Link href={item.href} className="block rounded-sm py-2 hover:bg-astryx-hover">
            <HStack gap={2} vAlign="center">
              <VStack gap={0} className="min-w-0 flex-1">
                <Text type="supporting" color="primary" maxLines={1} className="text-xs">{item.title}</Text>
                <Text type="supporting" className="text-xs">{group.title}{item.urgent ? " · À traiter" : ""}</Text>
              </VStack>
              {item.date && <time dateTime={item.date} className="shrink-0 text-xs text-astryx-secondary">{dateFormat.format(new Date(item.date))}</time>}
              <ArrowUpRight size={12} aria-hidden="true" className="shrink-0 text-astryx-secondary" />
            </HStack>
          </Link>
        </VStack>))}
      </VStack>
      {tasks === null && <Text type="supporting" role="status" className="text-xs">Vos tâches personnelles sont indisponibles.</Text>}
      {tasks !== null && visibleTasks.length === 0 && !groups.some(group => group.items.length) && <Text type="supporting" className="text-xs">Aucune tâche à faire pour le moment.</Text>}
      {completedCount > 0 && <button type="button" className="self-start text-xs text-astryx-secondary hover:underline"
        onClick={() => setShowCompleted(value => !value)}>{showCompleted ? "Masquer les tâches terminées" : `Tâches terminées (${completedCount})`}</button>}
    </VStack>
    <Drawer isOpen={open} onOpenChange={value => { if (!pending) setOpen(value); }} label="Créer une tâche" purpose="form" padding={6}
      experimental={{ isFullWidthOnMobile: true }}>
      <Layout header={<DrawerHeader title="Tâches" onOpenChange={value => { if (!pending) setOpen(value); }} />}
        content={<LayoutContent>
          <VStack as="form" gap={6} onSubmit={event => { event.preventDefault(); createTask(); }}>
            <Heading level={3}>Créer une tâche</Heading>
            <TextInput label="Nom de la tâche" isRequired value={title} onChange={setTitle} hasAutoFocus isDisabled={pending} />
            <TextArea label="Description" value={description} onChange={setDescription} placeholder="Ajouter une description" rows={4} isDisabled={pending} />
            <DateInput label="Date d’échéance" value={dueDate} onChange={setDueDate} placeholder="Sélectionner une date" hasClear isDisabled={pending} />
            {formError && <Text role="alert" className="text-calendar-red-text">{formError}</Text>}
            <HStack gap={3} hAlign="end" paddingBlockStart={4}>
              <Button label="Annuler" variant="secondary" onClick={() => setOpen(false)} isDisabled={pending} />
              <Button label="Enregistrer" variant="primary" type="submit" isLoading={pending} />
            </HStack>
          </VStack>
        </LayoutContent>} />
    </Drawer>
  </>;
}
