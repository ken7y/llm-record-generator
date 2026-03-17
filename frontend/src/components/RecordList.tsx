import type { RecordItem } from "../schema";
import { RecordCard } from "./RecordCard";

function SkeletonCard() {
  return (
    <div className="skeleton-card">
      <div className="skeleton-line skeleton-title" />
      <div className="skeleton-line skeleton-text" />
      <div className="skeleton-line skeleton-text skeleton-text--short" />
      <div className="skeleton-line skeleton-btn" />
    </div>
  );
}

interface RecordListProps {
  records: RecordItem[];
  isLoading?: boolean;
}

export function RecordList({ records, isLoading }: RecordListProps) {
  if (isLoading) {
    return (
      <div>
        <SkeletonCard />
        <SkeletonCard />
        <SkeletonCard />
      </div>
    );
  }

  if (records.length === 0) {
    return (
      <div className="empty-state">
        <div className="empty-state-icon">↗</div>
        <p className="empty-state-title">No records yet</p>
        <p className="empty-state-text">Submit a prompt above to generate records</p>
      </div>
    );
  }

  return (
    <div>
      <div className="records-header">
        <span className="records-count">
          {records.length} record{records.length !== 1 ? "s" : ""}
        </span>
      </div>
      {records.map((record) => (
        <RecordCard
          key={record.id}
          record={record}
        />
      ))}
    </div>
  );
}
