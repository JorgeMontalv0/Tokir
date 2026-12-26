interface Person {
  name: string
  age: number
  city?: string
  balance: number
}

function describePerson(person: Person, index: number): string {
  const line = `${index + 1}. ${person.name} (${person.age}) - ${person.city ?? 'unknown'}`
  if (person.balance > 0) {
    return `${line} owes $${person.balance.toFixed(2)}`
  }
  return line
}

function describePeople(people: Array<Person>): string {
  return people.map(describePerson).join('\n')
}

export { Person, describePeople }
