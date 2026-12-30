import { describe, expect, it } from "vitest";
import { render } from "@testing-library/react";
import Avatar from "./Avatar";

const draw = (name: string, photo?: string) =>
  render(<Avatar name={name} photo={photo} className="a" />).container.firstElementChild!;

describe("Avatar", () => {
  it("shows the first and last name's initials when there is no photo", () => {
    expect(draw("Dana Bar Lev")).toHaveTextContent(/^DL$/);
    expect(draw("  noa ")).toHaveTextContent(/^N$/);
    expect(draw("דנה לוי")).toHaveTextContent(/^דל$/);
    expect(draw("")).toHaveTextContent(/^$/);
  });

  it("shows the photo when there is one", () => {
    expect(draw("Dana Lev", "https://example.com/p.png")).toHaveAttribute("src", "https://example.com/p.png");
  });
});
