import { redirect } from 'next/navigation'

/** Legacy brewery-staff URL — portal lives under `/admin`. */
export default function StaffRedirectPage() {
  redirect('/admin')
}
