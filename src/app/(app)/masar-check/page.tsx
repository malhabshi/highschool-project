import { MasarCheck } from "@/components/masar-check";

export default function MasarCheckPage() {
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-800">Masar Check</h1>
        <p className="text-slate-500">
          Find students who already have an open profile on the main Masar website
        </p>
      </div>
      <MasarCheck />
    </div>
  );
}
