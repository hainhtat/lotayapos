import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { ErrorState, EmptyState, LoadingState, UnavailableState } from "./feedback";
import { Divider, Grid, MetricCard, PageContainer, PageHeader, Section, Stack } from "./layout";

describe("shared page layout and feedback", () => {
  it("provides page and section landmarks, layout helpers, and a metric card", () => {
    render(<PageContainer><PageHeader title="Dispatch" description="Parcel operation" /><Section id="queue" title="Queue"><Grid><MetricCard label="Parcels" value="128" detail="Today" /></Grid></Section><Stack><Divider /><span>End</span></Stack></PageContainer>);
    expect(screen.getByRole("heading", { name: "Dispatch", level: 1 })).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "Queue" })).toBeInTheDocument();
    expect(screen.getByText("128")).toBeInTheDocument();
    expect(screen.getByRole("separator")).toBeInTheDocument();
  });

  it("exposes loading and error semantics and lets empty-state actions be used", async () => {
    const user = userEvent.setup();
    const onAction = vi.fn();
    render(<><LoadingState label="Loading parcels" /><EmptyState title="No parcels" description="Change your filters." actionLabel="Clear filters" onAction={onAction} /><ErrorState title="Unavailable" description="Retry the request." /><UnavailableState title="No access" description="Ask a manager." /></>);
    expect(screen.getByRole("status")).toHaveTextContent("Loading parcels");
    expect(screen.getByRole("alert")).toHaveTextContent("Retry the request.");
    await user.click(screen.getByRole("button", { name: "Clear filters" }));
    expect(onAction).toHaveBeenCalledOnce();
    expect(screen.getByText("Ask a manager.")).toBeInTheDocument();
  });
});
