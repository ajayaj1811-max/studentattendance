
import { describe, test, expect } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import App from "./App";

describe("Student Attendance Management", () => {

  test("Display project heading", () => {
    render(<App />);

    expect(
      screen.getByText("Student Attendance Management")
    ).toBeInTheDocument();
  });

  test("Add a student", () => {
    render(<App />);

    fireEvent.change(
      screen.getByPlaceholderText("Student Name"),
      { target: { value: "Arun" } }
    );

    fireEvent.change(
      screen.getByPlaceholderText("Roll Number"),
      { target: { value: "101" } }
    );

    fireEvent.click(screen.getByText("Add Student"));

    expect(screen.getByText("Arun")).toBeInTheDocument();
    expect(screen.getByText("101")).toBeInTheDocument();
  });

});
