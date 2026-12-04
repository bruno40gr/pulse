/**
 * Typo-tolerant matching for contact search. People type names from memory, so a
 * single wrong letter ("Colin" for "Collin", "Sanches" for "Sanchez") has to find
 * the same family. Short terms are matched literally: fuzzing two or three letters
 * would match almost anything.
 */

const COMBINING_MARKS = /[\u0300-\u036f]/g

export function normalizeSearchText(value: string) {
  return value.normalize('NFD').replace(COMBINING_MARKS, '').toLowerCase()
}

export function searchTokens(value: string) {
  return normalizeSearchText(value).split(/[^a-z0-9]+/).filter(Boolean)
}

/** Distance allowed for a term of this length: none, one, or two edits. */
function allowedEdits(term: string) {
  const letters = term.replace(/[^a-z]/g, '')
  if (letters.length < 4) return 0
  // Two edits on a short name would collect unrelated families (Franks ≈ Franco).
  return letters.length >= 10 ? 2 : 1
}

/** Levenshtein distance capped at `max`; gives up early instead of filling a matrix. */
function withinEdits(left: string, right: string, max: number) {
  if (Math.abs(left.length - right.length) > max) return false
  let previous = Array.from({ length: right.length + 1 }, (_, index) => index)
  for (let row = 1; row <= left.length; row += 1) {
    const current = [row]
    let best = row
    for (let column = 1; column <= right.length; column += 1) {
      const cost = left[row - 1] === right[column - 1] ? 0 : 1
      current[column] = Math.min(previous[column] + 1, current[column - 1] + 1, previous[column - 1] + cost)
      best = Math.min(best, current[column])
    }
    if (best > max) return false
    previous = current
  }
  return previous[right.length] <= max
}

export function matchesSearchTerm(text: string, term: string) {
  const needle = normalizeSearchText(term).trim()
  if (!needle) return true
  const haystack = normalizeSearchText(text)
  if (haystack.includes(needle)) return true
  // Numbers are exact: a fuzzy phone number would ring the wrong person.
  if (/^\d+$/.test(needle)) return false
  const max = allowedEdits(needle)
  if (!max) return false
  return searchTokens(haystack).some(word => word !== needle && withinEdits(word, needle, max))
}

/** Every term must match somewhere in the text, as with the previous search. */
export function matchesSearchQuery(text: string, query: string) {
  const terms = searchTokens(query)
  return terms.length === 0 || terms.every(term => matchesSearchTerm(text, term))
}
