"use client";

import { useId, useState, type FormEvent } from "react";
import { Dialog, DialogContent } from "@/components/ui/Dialog";
import { FOCUS_RING } from "@/components/ui/variants";
import { MAX_COUNT, validateManualPeriod } from "@/lib/domain/business/manualPeriod";
import { plainError } from "@/lib/plainError";
import { fetchJson } from "@/lib/query/fetchJson";

const COUNT_FIELDS = [
  { key: "profileViews", label: "Profile views" },
  { key: "calls", label: "Calls" },
  { key: "websiteClicks", label: "Website clicks" },
  { key: "directions", label: "Directions" },
  { key: "messages", label: "Messages" },
  { key: "bookings", label: "Bookings" },
] as const;

type CountKey = (typeof COUNT_FIELDS)[number]["key"];

type FormState = { periodStart: string; periodEnd: string } & Record<CountKey, string>;

const EMPTY_FORM: FormState = {
  periodStart: "",
  periodEnd: "",
  profileViews: "",
  calls: "",
  websiteClicks: "",
  directions: "",
  messages: "",
  bookings: "",
};

const LABEL = "text-[12px] font-medium text-ui-text";
const INPUT = `min-h-10 w-full min-w-0 rounded-ui-sm border border-ui-border bg-ui-surface px-2.5 text-[13px] text-ui-text ${FOCUS_RING}`;
const BUTTON = `inline-flex min-h-10 items-center justify-center rounded-ui-md px-4 text-[13px] font-medium disabled:opacity-50 ${FOCUS_RING}`;

/** Blank means "no number" (null); anything else is handed to the validator as Number(...). */
function toCount(raw: string): number | null {
  return raw.trim() === "" ? null : Number(raw);
}

/** Manual entry of period totals, for when Google access is not available. */
export default function ManualEntryDialog({
  open,
  onClose,
  onSaved,
}: {
  open: boolean;
  onClose: () => void;
  onSaved: () => void;
}) {
  const id = useId();
  const formId = `${id}-form`;
  const [form, setForm] = useState<FormState>(EMPTY_FORM);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [wasOpen, setWasOpen] = useState(open);

  // Reset each time the dialog opens. Adjusting state during render avoids an effect.
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      setForm(EMPTY_FORM);
      setError(null);
    }
  }

  const today = new Date().toISOString().slice(0, 10);

  function setField(key: keyof FormState, value: string) {
    setForm((prev) => ({ ...prev, [key]: value }));
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;

    const payload: Record<string, unknown> = { periodStart: form.periodStart, periodEnd: form.periodEnd };
    for (const { key } of COUNT_FIELDS) payload[key] = toCount(form[key]);

    const checked = validateManualPeriod(payload);
    if (!checked.ok) {
      setError(checked.error);
      return;
    }

    setError(null);
    setSaving(true);
    try {
      await fetchJson("/api/agents/business/manual-metrics", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(checked.value),
      });
      onSaved();
      onClose();
    } catch (err) {
      console.error("Saving manual Google numbers failed", err);
      setError(plainError(err, "Could not save these numbers. Try again."));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next: boolean) => {
        if (!next && !saving) onClose();
      }}
    >
      <DialogContent
        title="Enter your Google numbers"
        description="Copy the numbers from Business Profile, Performance. Leave a box empty if you do not have that number."
        footer={
          <>
            <button
              type="button"
              onClick={onClose}
              className={`${BUTTON} border border-ui-border bg-ui-surface text-ui-text hover:bg-ui-surface-muted`}
            >
              Cancel
            </button>
            <button
              type="submit"
              form={formId}
              disabled={saving}
              className={`${BUTTON} bg-ui-primary text-ui-text-inverse hover:opacity-90`}
            >
              {saving ? "Saving…" : "Save"}
            </button>
          </>
        }
      >
        <form id={formId} noValidate onSubmit={save} className="flex flex-col gap-3 pt-1">
          <div className="grid grid-cols-2 gap-3">
            <div className="flex flex-col gap-1">
              <label htmlFor={`${id}-periodStart`} className={LABEL}>
                Start date
              </label>
              <input
                id={`${id}-periodStart`}
                type="date"
                max={today}
                value={form.periodStart}
                onChange={(e) => setField("periodStart", e.target.value)}
                className={INPUT}
              />
            </div>
            <div className="flex flex-col gap-1">
              <label htmlFor={`${id}-periodEnd`} className={LABEL}>
                End date
              </label>
              <input
                id={`${id}-periodEnd`}
                type="date"
                max={today}
                value={form.periodEnd}
                onChange={(e) => setField("periodEnd", e.target.value)}
                className={INPUT}
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            {COUNT_FIELDS.map(({ key, label }) => (
              <div key={key} className="flex flex-col gap-1">
                <label htmlFor={`${id}-${key}`} className={LABEL}>
                  {label}
                </label>
                <input
                  id={`${id}-${key}`}
                  type="number"
                  inputMode="numeric"
                  min={0}
                  max={MAX_COUNT}
                  step={1}
                  value={form[key]}
                  onChange={(e) => setField(key, e.target.value)}
                  className={INPUT}
                />
              </div>
            ))}
          </div>

          {error ? (
            <p role="alert" className="text-[12px] text-ui-danger">
              {error}
            </p>
          ) : null}

          <p className="text-[12px] text-ui-muted">Add the period just before this one as well to see the change.</p>
        </form>
      </DialogContent>
    </Dialog>
  );
}
