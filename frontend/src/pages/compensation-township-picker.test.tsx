import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import "@/i18n";
import { CompensationTownshipPicker } from "./compensation-township-picker";

const options = [
  { id: "one", code: "YGN-1", nameEn: "Kamayut", nameMy: "ကမာရွတ်" },
  { id: "two", code: "YGN-2", nameEn: "Hlaing", nameMy: "လှိုင်" },
];

function setViewport(width: number) {
  Object.defineProperty(window, "innerWidth", { configurable: true, value: width });
}

beforeEach(() => setViewport(390));
afterEach(() => { cleanup(); setViewport(1024); });

it("searches in both languages, stages a shortlist, and applies one active township", () => {
  const onChange = vi.fn();
  function Harness() {
    const [value, setValue] = useState("");
    return <CompensationTownshipPicker value={value} onChange={id => { onChange(id); setValue(id); }} disabled={false} options={options} />;
  }
  render(<Harness />);
  const dialog = screen.getByRole("dialog", { hidden: true });
  Object.assign(dialog, {
    showModal: () => dialog.setAttribute("open", ""),
    close: () => dialog.removeAttribute("open"),
  });

  fireEvent.click(screen.getByRole("button", { name: "Choose a township" }));
  const sheet = within(screen.getByRole("dialog"));
  fireEvent.change(sheet.getByRole("searchbox"), { target: { value: "kamayut" } });
  fireEvent.click(sheet.getByRole("button", { name: "Select all results" }));
  expect(sheet.getByRole("status")).toHaveTextContent("Selected: 1");
  fireEvent.change(sheet.getByRole("searchbox"), { target: { value: "YGN-2" } });
  expect(sheet.getByRole("checkbox", { name: "Hlaing" })).toBeInTheDocument();
  fireEvent.change(sheet.getByRole("searchbox"), { target: { value: "လှိုင်" } });
  fireEvent.click(sheet.getByRole("button", { name: "Select all results" }));
  expect(sheet.getByRole("status")).toHaveTextContent("Selected: 2");
  fireEvent.change(sheet.getByRole("searchbox"), { target: { value: "" } });
  fireEvent.click(sheet.getByRole("button", { name: "Select all results" }));
  expect(sheet.getByRole("status")).toHaveTextContent("Selected: 2");
  expect(screen.queryByText("YGN-1")).not.toBeInTheDocument();
  expect(screen.queryByText("YGN-2")).not.toBeInTheDocument();
  fireEvent.click(sheet.getByRole("radio", { name: "Hlaing" }));
  expect(onChange).not.toHaveBeenCalled();
  fireEvent.click(sheet.getByRole("button", { name: "Apply" }));
  expect(onChange).toHaveBeenCalledWith("two");

  fireEvent.click(screen.getByRole("button", { name: /Township: Hlaing/ }));
  const reopened = within(screen.getByRole("dialog"));
  fireEvent.click(reopened.getByRole("button", { name: "Remove Hlaing" }));
  fireEvent.click(reopened.getByRole("button", { name: "Apply" }));
  expect(onChange).toHaveBeenLastCalledWith("one");
});

it("uses a desktop popover and exposes the empty-results state", () => {
  setViewport(1024);
  const onChange = vi.fn();
  render(<CompensationTownshipPicker value="" onChange={onChange} disabled={false} options={options} />);
  fireEvent.click(screen.getByRole("button", { name: "Choose a township" }));
  const popover = within(screen.getByRole("dialog"));
  fireEvent.change(popover.getByRole("searchbox"), { target: { value: "no township by this name" } });
  expect(popover.getByText("No matching townships")).toBeInTheDocument();
});
