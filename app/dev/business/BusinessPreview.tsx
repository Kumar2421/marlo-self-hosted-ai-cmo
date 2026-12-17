"use client";

import { useState } from "react";
import BusinessView from "@/components/dashboard/business/BusinessView";
import { businessFixture, manualFixture } from "@/lib/domain/business/fixtures";
import type { BusinessRange, BusinessState } from "@/lib/domain/business/types";

const STATES: BusinessState[] = ["not_connected", "pending_approval", "collecting", "ok", "needs_reconnect", "error"];

export default function BusinessPreview() {
  const [range, setRange] = useState<BusinessRange>(28);
  const noop = () => {};

  return (
    <main className="min-h-screen bg-gray-100 p-6">
      <h1 className="mb-6 text-lg font-semibold text-gray-900">Business tab states</h1>
      <div className="space-y-10">
        {STATES.map((state) => (
          <section key={state}>
            <h2 className="mb-2 font-mono text-[12px] text-gray-600">{state}</h2>
            <div className="w-[400px] max-w-full rounded-xl bg-white p-4 shadow-sm">
              <BusinessView summary={businessFixture(state)} range={range} onRangeChange={setRange} onEnterManual={noop} />
            </div>
          </section>
        ))}
        <section>
          <h2 className="mb-2 font-mono text-[12px] text-gray-600">manual (entered by hand)</h2>
          <div className="w-[400px] max-w-full rounded-xl bg-white p-4 shadow-sm">
            <BusinessView summary={manualFixture()} range={range} onRangeChange={setRange} onEnterManual={noop} />
          </div>
        </section>
      </div>
    </main>
  );
}
