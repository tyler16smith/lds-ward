/** The parts of a sacrament program, in the order they happen. */
export const sacramentFields = [
  { name: 'presiding', label: 'Presiding' },
  { name: 'conducting', label: 'Conducting' },
  { name: 'chorister', label: 'Chorister' },
  { name: 'organist', label: 'Organist' },
  { name: 'openingHymn', label: 'Opening hymn' },
  { name: 'invocation', label: 'Invocation' },
  { name: 'sacramentHymn', label: 'Sacrament hymn' },
  { name: 'speakers', label: 'Speakers' },
  { name: 'closingHymn', label: 'Closing hymn' },
  { name: 'benediction', label: 'Benediction' },
  { name: 'announcements', label: 'Announcements' },
] as const
