/** Known programmatic exits must ask mounted school editors before side effects. */
export const schoolNavigationEvent = 'pulse:school-navigation-request'

export function requestSchoolNavigation() {
  return window.dispatchEvent(new Event(schoolNavigationEvent, { cancelable: true }))
}