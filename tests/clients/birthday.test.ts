import { describe, expect, it } from "vitest";
import { birthdayInYear, birthdayOffset, daysUntilBirthday, isValidBirthday } from "@/server/clients";

describe("isValidBirthday", () => {
  it("aceita datas que existem, inclusive 29/02", () => {
    expect(isValidBirthday(15, 3)).toBe(true);
    expect(isValidBirthday(29, 2)).toBe(true);
    expect(isValidBirthday(31, 12)).toBe(true);
  });
  it("recusa dia ou mês que não existem", () => {
    expect(isValidBirthday(30, 2)).toBe(false);
    expect(isValidBirthday(31, 4)).toBe(false);
    expect(isValidBirthday(0, 1)).toBe(false);
    expect(isValidBirthday(1, 13)).toBe(false);
    expect(isValidBirthday(1.5, 1)).toBe(false);
  });
});

describe("birthdayInYear", () => {
  it("29/02 vira 28/02 em ano não bissexto e continua 29/02 em bissexto", () => {
    expect(birthdayInYear(29, 2, 2030)).toBe("2030-02-28");
    expect(birthdayInYear(29, 2, 2032)).toBe("2032-02-29");
    expect(birthdayInYear(29, 2, 2100)).toBe("2100-02-28");
  });
});

describe("daysUntilBirthday", () => {
  it("hoje é 0; amanhã é 1", () => {
    expect(daysUntilBirthday(10, 6, "2030-06-10")).toBe(0);
    expect(daysUntilBirthday(11, 6, "2030-06-10")).toBe(1);
  });
  it("quem já passou neste ano conta para o próximo ano", () => {
    expect(daysUntilBirthday(9, 6, "2030-06-10")).toBe(364);
  });
  it("atravessa a virada de ano", () => {
    expect(daysUntilBirthday(2, 1, "2030-12-30")).toBe(3);
  });
  it("29/02 em ano não bissexto comemora em 28/02", () => {
    expect(daysUntilBirthday(29, 2, "2030-02-27")).toBe(1);
    expect(daysUntilBirthday(29, 2, "2030-02-28")).toBe(0);
  });
});

describe("birthdayOffset", () => {
  it("today só pega quem faz hoje", () => {
    expect(birthdayOffset(10, 6, "2030-06-10", "today")).toBe(0);
    expect(birthdayOffset(11, 6, "2030-06-10", "today")).toBeNull();
  });
  it("week pega de hoje até 6 dias à frente, inclusive virando o ano", () => {
    expect(birthdayOffset(16, 6, "2030-06-10", "week")).toBe(6);
    expect(birthdayOffset(17, 6, "2030-06-10", "week")).toBeNull();
    expect(birthdayOffset(3, 1, "2030-12-30", "week")).toBe(4);
  });
  it("month pega o mês corrente inteiro, com negativo para quem já passou", () => {
    expect(birthdayOffset(2, 6, "2030-06-10", "month")).toBe(-8);
    expect(birthdayOffset(30, 6, "2030-06-10", "month")).toBe(20);
    expect(birthdayOffset(1, 7, "2030-06-10", "month")).toBeNull();
  });
  it("month em fevereiro inclui 29/02 como 28/02 em ano não bissexto", () => {
    expect(birthdayOffset(29, 2, "2030-02-10", "month")).toBe(18);
  });
});
