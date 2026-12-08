/** The strongest local authentication the device offers. */
export enum BiometryKind {
  /** Only a device passcode, or no lock at all. */
  None,
  FaceID,
  TouchID,
  OpticID,
  /** Android: a class 2 or 3 biometric such as a fingerprint or face. */
  Biometric,
}
