export interface Person {
  name: string;
  age: number;
  city?: string;
  balance: number;
}

export function describePeople(people: Person[]): string {
  return people
    .map(({ name, age, city, balance }, i) => {
      const owes = balance > 0 ? ` owes $${balance.toFixed(2)}` : "";
      return `${i + 1}. ${name} (${age}) - ${city ?? "unknown"}${owes}`;
    })
    .join("\n");
}
