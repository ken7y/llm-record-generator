import { useState, useEffect } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { updateRecord, deleteRecord } from "../api";
import type { RecordItem } from "../schema";

interface RecordCardProps {
  record: RecordItem;
}

export function RecordCard({ record }: RecordCardProps) {
  const queryClient = useQueryClient();
  const [isEditing, setIsEditing] = useState(false);
  const [saved, setSaved] = useState(false);
  const [title, setTitle] = useState(record.title);
  const [description, setDescription] = useState(record.description);

  // Clear the "saved" highlight after 1.5s, with cleanup on unmount
  useEffect(() => {
    if (!saved) return;
    const id = setTimeout(() => setSaved(false), 1500);
    return () => clearTimeout(id);
  }, [saved]);

  const updateMutation = useMutation({
    mutationFn: (updates: { title: string; description: string }) =>
      updateRecord(record.id, updates),
    onSuccess: (updatedRecord) => {
      queryClient.setQueryData<RecordItem[]>(
        ["records", record.promptId],
        (old = []) => old.map((r) => (r.id === updatedRecord.id ? updatedRecord : r)),
      );
      setIsEditing(false);
      setSaved(true);
    },
  });

  const deleteMutation = useMutation({
    mutationFn: () => deleteRecord(record.id),
    onSuccess: () => {
      queryClient.setQueryData<RecordItem[]>(
        ["records", record.promptId],
        (old = []) => old.filter((r) => r.id !== record.id),
      );
    },
  });

  const handleEdit = () => {
    deleteMutation.reset();
    setTitle(record.title);
    setDescription(record.description);
    setIsEditing(true);
  };

  const handleCancel = () => {
    setTitle(record.title);
    setDescription(record.description);
    updateMutation.reset();
    setIsEditing(false);
  };

  return (
    <div className={`record-card${saved ? " record-card--saved" : ""}`}>
      {isEditing ? (
        <>
          <input value={title} onChange={(e) => setTitle(e.target.value)} className="edit-input" aria-label="Title" />
          <textarea value={description} onChange={(e) => setDescription(e.target.value)} rows={3} className="edit-textarea" aria-label="Description" />
          {updateMutation.isError && (
            <p className="record-error">Failed to save. Please try again.</p>
          )}
          <div className="edit-actions">
            <button
              onClick={() => updateMutation.mutate({ title, description })}
              disabled={updateMutation.isPending || !title.trim() || !description.trim()}
              className="btn btn-primary"
            >
              {updateMutation.isPending ? "Saving..." : "Save"}
            </button>
            <button onClick={handleCancel} disabled={updateMutation.isPending} className="btn btn-ghost">
              Cancel
            </button>
          </div>
        </>
      ) : (
        <>
          <h3 className="record-title">{record.title}</h3>
          <p className="record-description">{record.description}</p>
          {deleteMutation.isError && (
            <p className="record-error">Failed to delete. Please try again.</p>
          )}
          <div className="record-actions">
            <button onClick={handleEdit} disabled={deleteMutation.isPending} className="btn btn-ghost">Edit</button>
            <button
              onClick={() => { if (window.confirm("Delete this record?")) deleteMutation.mutate(); }}
              disabled={deleteMutation.isPending}
              className="btn btn-danger"
            >
              {deleteMutation.isPending ? "Deleting..." : "Delete"}
            </button>
          </div>
        </>
      )}
    </div>
  );
}
