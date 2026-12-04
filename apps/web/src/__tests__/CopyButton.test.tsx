import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { CopyButton } from "../components/CopyButton";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function clipboard(writeText: (text: string) => Promise<void>) {
  vi.stubGlobal("navigator", { clipboard: { writeText } });
}

describe("Copy button feedback", () => {
  it("confirms only a completed copy and restores the button after a short delay", async () => {
    vi.useFakeTimers();
    let finish!: () => void;
    const writeText = vi.fn(() => new Promise<void>(resolve => { finish = resolve; }));
    clipboard(writeText);
    render(<CopyButton text="https://example.com/api/predict" label="Copy endpoint" />);
    const button = screen.getByRole("button", { name: "Copy endpoint" });
    fireEvent.click(button);
    expect(writeText).toHaveBeenCalledWith("https://example.com/api/predict");
    expect(screen.queryByText("Copied!")).toBeNull();
    expect((button as HTMLButtonElement).disabled).toBe(true);
    await act(async () => { finish(); });
    expect(screen.getByRole("status").textContent).toBe("Copied!");
    act(() => { vi.advanceTimersByTime(2500); });
    expect(screen.queryByText("Copied!")).toBeNull();
    expect((button as HTMLButtonElement).disabled).toBe(false);
  });

  it("shows denied clipboard access and allows another attempt", async () => {
    const writeText = vi.fn().mockRejectedValueOnce(new Error("Permission denied"))
      .mockResolvedValueOnce(undefined);
    clipboard(writeText);
    render(<CopyButton text="another user's endpoint" label="Copy endpoint" />);
    fireEvent.click(screen.getByRole("button", { name: "Copy endpoint" }));
    expect((await screen.findByRole("alert")).textContent).toBe("Copy failed. Try again.");
    expect(screen.queryByText("Copied!")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Copy endpoint" }));
    await screen.findByText("Copied!");
  });

  it("does not confirm an old endpoint when the displayed endpoint changes", async () => {
    let finish!: () => void;
    clipboard(vi.fn(() => new Promise<void>(resolve => { finish = resolve; })));
    const { rerender } = render(<CopyButton text="first endpoint" label="Copy endpoint" />);
    fireEvent.click(screen.getByRole("button", { name: "Copy endpoint" }));
    rerender(<CopyButton text="second endpoint" label="Copy endpoint" />);
    await act(async () => { finish(); });
    expect(screen.queryByText("Copied!")).toBeNull();
  });
});
