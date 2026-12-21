// Full names for the 32 current NHL teams, for global search ("oilers" -> EDM). Tricodes match the ones
// already used everywhere else on the site (team.html?t=, logo URLs). No logic depends on conference/division.
export const TEAMS = [
  ['ANA', 'Anaheim Ducks'], ['BOS', 'Boston Bruins'], ['BUF', 'Buffalo Sabres'],
  ['CGY', 'Calgary Flames'], ['CAR', 'Carolina Hurricanes'], ['CHI', 'Chicago Blackhawks'], ['COL', 'Colorado Avalanche'],
  ['CBJ', 'Columbus Blue Jackets'], ['DAL', 'Dallas Stars'], ['DET', 'Detroit Red Wings'], ['EDM', 'Edmonton Oilers'],
  ['FLA', 'Florida Panthers'], ['LAK', 'Los Angeles Kings'], ['MIN', 'Minnesota Wild'], ['MTL', 'Montreal Canadiens'],
  ['NSH', 'Nashville Predators'], ['NJD', 'New Jersey Devils'], ['NYI', 'New York Islanders'], ['NYR', 'New York Rangers'],
  ['OTT', 'Ottawa Senators'], ['PHI', 'Philadelphia Flyers'], ['PIT', 'Pittsburgh Penguins'], ['SJS', 'San Jose Sharks'],
  ['SEA', 'Seattle Kraken'], ['STL', 'St. Louis Blues'], ['TBL', 'Tampa Bay Lightning'], ['TOR', 'Toronto Maple Leafs'],
  ['UTA', 'Utah Mammoth'], ['VAN', 'Vancouver Canucks'], ['VGK', 'Vegas Golden Knights'], ['WSH', 'Washington Capitals'],
  ['WPG', 'Winnipeg Jets'],
];

const fold = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/** Teams whose tricode or full name matches every word of q (accents ignored). Tricode match also catches exact "EDM". */
export function matchTeams(q, limit = 5) {
  const words = fold(q).split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const hit = ([a, name]) => { const f = `${fold(a)} ${fold(name)}`; return words.every((w) => f.includes(w)); };
  return TEAMS.filter(hit).slice(0, limit).map(([a, name]) => ({ a, name }));
}
