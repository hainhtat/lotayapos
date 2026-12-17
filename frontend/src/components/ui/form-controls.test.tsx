import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { Checkbox, DateInput, FormField, MultiSelect, Radio, SearchInput, Switch } from "./form-controls";

describe("shared form controls", () => {
  it("associates label, hint, and error descriptions with the control", () => {
    render(<FormField id="rider" label="Rider" hint="Choose an active rider." error="This rider is unavailable."><SearchInput /></FormField>);
    const input = screen.getByRole("searchbox", { name: "Rider" });
    expect(input).toHaveAttribute("id", "rider");
    expect(input).toHaveAttribute("aria-invalid", "true");
    expect(input).toHaveAttribute("aria-describedby", "rider-description rider-error");
    expect(screen.getByText("This rider is unavailable.")).toBeInTheDocument();
  });

  it("preserves caller descriptions and invalid state when wrapping a control", () => {
    render(<FormField id="existing" label="Existing" hint="Extra hint"><SearchInput aria-describedby="external-help" aria-invalid /></FormField>);
    const control = screen.getByRole("searchbox", { name: "Existing" });
    expect(control).toHaveAttribute("aria-describedby", "external-help existing-description");
    expect(control).toHaveAttribute("aria-invalid", "true");
  });

  it("provides native date, checkbox, radio, switch, and multi-select behavior", async () => {
    const user = userEvent.setup();
    render(<>
      <FormField id="date" label="Pickup date"><DateInput /></FormField>
      <FormField id="include" label="Include delivered"><Checkbox /></FormField>
      <FormField id="cash" label="Rider cash"><Radio name="collection" value="cash" /></FormField>
      <FormField id="notifications" label="Notifications"><Switch /></FormField>
      <FormField id="townships" label="Townships"><MultiSelect options={[{ value: "a", label: "Kamayut" }, { value: "b", label: "Hlaing" }, { value: "c", label: "ကမာရွတ်" }]} /></FormField>
    </>);
    expect(screen.getByLabelText("Pickup date")).toHaveAttribute("type", "date");
    const checkbox = screen.getByRole("checkbox", { name: "Include delivered" });
    await user.click(checkbox);
    expect(checkbox).toBeChecked();
    expect(screen.getByRole("radio", { name: "Rider cash" })).toHaveAttribute("value", "cash");
    const toggle = screen.getByRole("switch", { name: "Notifications" });
    await user.click(toggle);
    expect(toggle).toBeChecked();
    const multi = screen.getByRole("listbox", { name: "Townships" });
    await user.selectOptions(multi, ["a", "c"]);
    expect(screen.getByRole("option", { name: "Kamayut" })).toHaveProperty("selected", true);
    expect(screen.getByRole("option", { name: "ကမာရွတ်" })).toHaveProperty("selected", true);
  });
});
