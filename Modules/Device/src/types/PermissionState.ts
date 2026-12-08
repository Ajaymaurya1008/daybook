/**
 * Whether the app may use a protected capability.
 * `NotDetermined` means the user has not been asked yet and a request will show the system prompt.
 */
export enum PermissionState {
  NotDetermined,
  Granted,
  Denied,
}
