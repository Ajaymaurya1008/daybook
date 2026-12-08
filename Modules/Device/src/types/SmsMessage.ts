/** One message from the device SMS inbox. */
export interface SmsMessage {
  id: string
  /** Sender address, for example "VM-HDFCBK" or a phone number. */
  sender: string
  body: string
  /** Delivery time in milliseconds since the Unix epoch. */
  receivedAt: number
}
