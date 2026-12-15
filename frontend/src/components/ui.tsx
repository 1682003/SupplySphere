import type { Status } from "@/types";

export function StatusBadge({ status }: { status: Status }) {
  const styles: Record<Status, string> = {
    Approved: "bg-emerald-50 text-emerald-700 ring-emerald-600/20",
    Pending: "bg-amber-50 text-amber-700 ring-amber-600/20",
    "In Progress": "bg-blue-50 text-blue-700 ring-blue-600/20",
    Completed: "bg-green-50 text-green-700 ring-green-600/20",
    Delayed: "bg-orange-50 text-orange-700 ring-orange-600/20",
    "On Hold": "bg-rose-50 text-rose-700 ring-rose-600/20",
    Critical: "bg-red-50 text-red-700 ring-red-600/20",
    Received: "bg-teal-50 text-teal-700 ring-teal-600/20",
    Released: "bg-emerald-50 text-emerald-700 ring-emerald-600/20",
  };

  return (
    <span className={`inline-flex rounded-full px-2.5 py-1 text-xs font-semibold ring-1 ring-inset ${styles[status]}`}>
      {status}
    </span>
  );
}

export function SectionHeading({
  title,
  description,
  action,
}: {
  title: string;
  description: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
      <div>
        <h2 className="text-xl font-bold tracking-tight text-slate-900">{title}</h2>
        <p className="mt-1 text-sm text-slate-500">{description}</p>
      </div>
      {action}
    </div>
  );
}

export function MetricCard({
  label,
  value,
  change,
  icon,
  tone = "blue",
}: {
  label: string;
  value: string;
  change: string;
  icon: string;
  tone?: "blue" | "green" | "amber" | "purple";
}) {
  const tones = {
    blue: "bg-blue-50 text-blue-700",
    green: "bg-emerald-50 text-emerald-700",
    amber: "bg-amber-50 text-amber-700",
    purple: "bg-violet-50 text-violet-700",
  };

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
      <div className="flex items-start justify-between">
        <p className="text-sm font-medium text-slate-500">{label}</p>
        <span className={`flex h-10 w-10 items-center justify-center rounded-xl text-lg ${tones[tone]}`}>{icon}</span>
      </div>
      <p className="mt-4 text-2xl font-bold tracking-tight text-slate-900">{value}</p>
      <p className="mt-1 text-xs text-slate-500">{change}</p>
    </div>
  );
}
