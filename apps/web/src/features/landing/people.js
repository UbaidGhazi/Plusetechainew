// The fictional people and businesses in the landing page's demo pictures (hero dashboard,
// dashboard section, agents). Names, numbers and businesses are made up. `photo` points to a
// licensed stock portrait in /public/people (added once approved); without one, initials show.

export const PEOPLE = {
  'Maya Chen': { photo: null },
  'Omar Haddad': { photo: null },
  'Priya Nair': { photo: null },
  'Lucas Martin': { photo: null },
  'Dana Lee': { photo: null },
  'Noah Patel': { photo: null },
  'Ella Moreau': { photo: null },
  'Grace Kim': { photo: null },
  // The team members who follow up.
  Sam: { photo: '/people/sam.webp' },
  Alex: { photo: '/people/alex.webp' },
  Jordan: { photo: '/people/jordan.webp' },
  // Staff of the example businesses in the dashboard section.
  Mia: { photo: null },
  Leo: { photo: null },
  Hana: { photo: null },
  Omar: { photo: null },
  Priya: { photo: null },
  Dana: { photo: null },
  Ravi: { photo: null },
  Ella: { photo: null },
  Noah: { photo: null },
}

export const photoOf = (name) => PEOPLE[name]?.photo ?? null
