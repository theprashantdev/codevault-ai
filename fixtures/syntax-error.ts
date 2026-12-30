export interface UserProfile {
  id: string;
  displayName: string;
}

export function formatGreeting(user: UserProfile): string {
  const message = `Hello, ${user.displayName}`;
  return message;
}
export function brokenSyntax(value: number {
  return value * 2;
}
