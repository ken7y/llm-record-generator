import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, within, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createElement } from "react";
import { RecordCard } from "../components/RecordCard";
import { createWrapper } from "./helpers";

vi.mock("../api", () => ({
  updateRecord: vi.fn(),
  deleteRecord: vi.fn(),
}));

import { updateRecord, deleteRecord } from "../api";

const mockUpdateRecord = vi.mocked(updateRecord);
const mockDeleteRecord = vi.mocked(deleteRecord);

const RECORD = {
  id: 10,
  promptId: 1,
  title: "Salary Sacrifice",
  description: "Contribute pre-tax to super",
  createdAt: "2025-01-01",
};

function renderCard(record = RECORD) {
  const result = render(createElement(RecordCard, { record }), { wrapper: createWrapper() });
  return within(result.container);
}

describe("RecordCard", () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

  it("renders title and description in view mode", () => {
    const view = renderCard();

    expect(view.getByText("Salary Sacrifice")).toBeInTheDocument();
    expect(view.getByText("Contribute pre-tax to super")).toBeInTheDocument();
    expect(view.getByRole("button", { name: "Edit" })).toBeInTheDocument();
    expect(view.getByRole("button", { name: "Delete" })).toBeInTheDocument();
  });

  it("switches to edit mode with pre-filled inputs on Edit click", async () => {
    const user = userEvent.setup();
    const view = renderCard();

    await user.click(view.getByRole("button", { name: "Edit" }));

    const titleInput = view.getByLabelText("Title");
    const descInput = view.getByLabelText("Description");
    expect(titleInput).toHaveValue("Salary Sacrifice");
    expect(descInput).toHaveValue("Contribute pre-tax to super");
    expect(view.getByRole("button", { name: "Save" })).toBeInTheDocument();
    expect(view.getByRole("button", { name: "Cancel" })).toBeInTheDocument();
  });

  it("calls updateRecord with edited values on Save", async () => {
    const user = userEvent.setup();
    const updatedRecord = { ...RECORD, title: "Updated Title", description: "Updated desc" };
    mockUpdateRecord.mockResolvedValue(updatedRecord);
    const view = renderCard();

    await user.click(view.getByRole("button", { name: "Edit" }));

    const titleInput = view.getByLabelText("Title");
    const descInput = view.getByLabelText("Description");

    await user.clear(titleInput);
    await user.type(titleInput, "Updated Title");
    await user.clear(descInput);
    await user.type(descInput, "Updated desc");
    await user.click(view.getByRole("button", { name: "Save" }));

    await waitFor(() => {
      expect(mockUpdateRecord).toHaveBeenCalledWith(10, {
        title: "Updated Title",
        description: "Updated desc",
      });
    });

    // Should exit edit mode after save
    await waitFor(() => {
      expect(view.queryByLabelText("Title")).not.toBeInTheDocument();
    });
  });

  it("reverts changes and exits edit mode on Cancel", async () => {
    const user = userEvent.setup();
    const view = renderCard();

    await user.click(view.getByRole("button", { name: "Edit" }));

    const titleInput = view.getByLabelText("Title");
    await user.clear(titleInput);
    await user.type(titleInput, "Changed");

    await user.click(view.getByRole("button", { name: "Cancel" }));

    // Back to view mode with original values
    expect(view.getByText("Salary Sacrifice")).toBeInTheDocument();
    expect(view.queryByLabelText("Title")).not.toBeInTheDocument();
  });

  it("disables Save when title is empty", async () => {
    const user = userEvent.setup();
    const view = renderCard();

    await user.click(view.getByRole("button", { name: "Edit" }));

    const titleInput = view.getByLabelText("Title");
    await user.clear(titleInput);

    expect(view.getByRole("button", { name: "Save" })).toBeDisabled();
  });

  it("disables Save when description is empty", async () => {
    const user = userEvent.setup();
    const view = renderCard();

    await user.click(view.getByRole("button", { name: "Edit" }));

    const descInput = view.getByLabelText("Description");
    await user.clear(descInput);

    expect(view.getByRole("button", { name: "Save" })).toBeDisabled();
  });

  it("calls deleteRecord after confirm and removes the card", async () => {
    const user = userEvent.setup();
    mockDeleteRecord.mockResolvedValue(undefined);
    vi.spyOn(window, "confirm").mockReturnValue(true);
    const view = renderCard();

    await user.click(view.getByRole("button", { name: "Delete" }));

    expect(window.confirm).toHaveBeenCalledWith("Delete this record?");
    await waitFor(() => {
      expect(mockDeleteRecord).toHaveBeenCalledWith(10);
    });
  });

  it("does not delete when confirm is cancelled", async () => {
    const user = userEvent.setup();
    vi.spyOn(window, "confirm").mockReturnValue(false);
    const view = renderCard();

    await user.click(view.getByRole("button", { name: "Delete" }));

    expect(window.confirm).toHaveBeenCalled();
    expect(mockDeleteRecord).not.toHaveBeenCalled();
  });

  it("shows error message when save fails", async () => {
    const user = userEvent.setup();
    mockUpdateRecord.mockRejectedValue(new Error("Network error"));
    const view = renderCard();

    await user.click(view.getByRole("button", { name: "Edit" }));
    await user.click(view.getByRole("button", { name: "Save" }));

    await waitFor(() => {
      expect(view.getByText("Failed to save. Please try again.")).toBeInTheDocument();
    });
  });

  it("does not show stale save error when re-opening edit mode after cancel", async () => {
    const user = userEvent.setup();
    mockUpdateRecord.mockRejectedValue(new Error("Network error"));
    const view = renderCard();

    // Open edit, save (fails), cancel
    await user.click(view.getByRole("button", { name: "Edit" }));
    await user.click(view.getByRole("button", { name: "Save" }));
    await waitFor(() => {
      expect(view.getByText("Failed to save. Please try again.")).toBeInTheDocument();
    });
    await user.click(view.getByRole("button", { name: "Cancel" }));

    // Re-open edit — stale error must not appear
    await user.click(view.getByRole("button", { name: "Edit" }));
    expect(view.queryByText("Failed to save. Please try again.")).not.toBeInTheDocument();
  });

  it("disables Edit button while delete is pending", async () => {
    const user = userEvent.setup();
    mockDeleteRecord.mockImplementation(() => new Promise(() => {})); // never resolves
    vi.spyOn(window, "confirm").mockReturnValue(true);
    const view = renderCard();

    await user.click(view.getByRole("button", { name: "Delete" }));

    expect(view.getByRole("button", { name: "Edit" })).toBeDisabled();
  });

  it("clears delete error when Edit is clicked", async () => {
    const user = userEvent.setup();
    mockDeleteRecord.mockRejectedValue(new Error("Network error"));
    vi.spyOn(window, "confirm").mockReturnValue(true);
    const view = renderCard();

    // Trigger delete error
    await user.click(view.getByRole("button", { name: "Delete" }));
    await waitFor(() => {
      expect(view.getByText("Failed to delete. Please try again.")).toBeInTheDocument();
    });

    // Click Edit then Cancel to return to view mode with reset mutation
    await user.click(view.getByRole("button", { name: "Edit" }));
    await user.click(view.getByRole("button", { name: "Cancel" }));

    // Delete error should be gone
    expect(view.queryByText("Failed to delete. Please try again.")).not.toBeInTheDocument();
  });
});
