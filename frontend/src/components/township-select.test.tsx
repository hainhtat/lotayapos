import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { TownshipSelect } from "./township-select";

const options = [
  { id: "a", nameEn: "Pabedan", nameMy: "ပန်းဘဲတန်း", deliveryFee: 0, district: { id: "d", nameEn: "Yangon", regionState: { nameEn: "Yangon Region" } } },
  { id: "b", nameEn: "Sanchaung", nameMy: "စမ်းချောင်း", deliveryFee: 0 },
];
describe("TownshipSelect", () => {
  it("searches both languages and geographic context and selects the canonical ID by keyboard", async () => {
    const onChange = vi.fn();
    const user = userEvent.setup();
    render(<TownshipSelect options={options} value="" onChange={onChange} label="Township" />);
    const input = screen.getByRole("combobox", { name: "Township" });
    await user.type(input, "Pabedan");
    expect(screen.getByRole("option")).toHaveTextContent("ပန်းဘဲတန်း");
    await user.clear(input);
    await user.type(input, "ပန်းဘဲတန်း");
    await user.keyboard("{Enter}");
    expect(onChange).toHaveBeenCalledWith("a");
    await user.clear(input);
    await user.type(input, "Yangon Region");
    expect(screen.getByRole("option")).toHaveTextContent("Pabedan");
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
  });
});

it("ranks exact township names before prefixes and substrings, preserving ties", async () => {
  const user = userEvent.setup();
  const options = ["Hlaingbwe", "Mahlaing", "Hlaing", "Hlaingtharyar", "Shwe Hlaing"].map(nameEn => ({
    id: nameEn, nameEn, deliveryFee: 0,
  }));
  render(<TownshipSelect options={options} value="" onChange={vi.fn()} label="Township" />);
  await user.type(screen.getByRole("combobox", { name: "Township" }), "hlaing");
  expect(screen.getAllByRole("option").map(option => option.textContent)).toEqual([
    "Hlaing", "Hlaingbwe", "Hlaingtharyar", "Mahlaing", "Shwe Hlaing",
  ]);
});
