import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

describe('Firestore Security Rules & Blueprint Invariants', () => {
  const rulesText = fs.readFileSync(path.resolve(process.cwd(), 'firestore.rules'), 'utf8');
  const blueprint = JSON.parse(
    fs.readFileSync(path.resolve(process.cwd(), 'firebase-blueprint.json'), 'utf8')
  ) as { entities: Record<string, unknown>; firestore: Record<string, unknown> };

  it('denies unauthenticated default access and protects private/admin collections', () => {
    expect(rulesText).toContain("rules_version = '2';");
    expect(rulesText).toContain('match /{document=**}');
    expect(rulesText).toContain('allow read, write: if false;');
    expect(rulesText).toContain('request.auth != null');
    expect(rulesText).toContain('elt65132@gmail.com');
    expect(rulesText).toContain('request.auth.token.email_verified == true');
  });

  it('prevents ownerId hijacking and privilege escalation in user profiles and projects', () => {
    expect(rulesText).toContain('incoming().role == existing().role');
    expect(rulesText).toContain('incoming().ownerId == request.auth.uid');
    expect(rulesText).toContain('incoming().ownerId == existing().ownerId');
  });

  it('matches entities declared in firebase-blueprint.json', () => {
    expect(blueprint.entities).toHaveProperty('UserPublicProfile');
    expect(blueprint.entities).toHaveProperty('UserPrivateProfile');
    expect(blueprint.entities).toHaveProperty('AdminMarker');
    expect(blueprint.entities).toHaveProperty('Project');
    expect(blueprint.entities).toHaveProperty('ProjectVersion');
    expect(blueprint.entities).toHaveProperty('ProjectAsset');
  });
});
