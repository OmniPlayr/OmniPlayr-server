export const profileSections = {
    pin: 'settings.profile.lock',
    authenticator: 'settings.profile.authenticator',
    passkeys: 'settings.profile.passkeys',
    devices: 'settings.profile.devices',
} as const;

export type ProfileSection = keyof typeof profileSections;

export function getProfileSection(value: string | undefined): ProfileSection | undefined {
    if (value && Object.hasOwn(profileSections, value)) return value as ProfileSection;
}
