import { Device } from './device.entity';
import * as bcrypt from 'bcryptjs';
import { instanceToPlain } from 'class-transformer';

describe('Device Entity', () => {
  let device: Device;

  beforeEach(() => {
    device = new Device();
    device.id = 1;
    device.deviceName = 'test-device';
    device.username = 'test-user';
    device.passwordHash = 'hashed-password';
    device.isActive = true;
    device.createdAt = new Date();
    device.updatedAt = new Date();
  });
  describe('validatePassword', () => {
    beforeEach(async () => {
      // Set up a known password hash for testing
      const plainPassword = 'test-password-123';
      device.passwordHash = await bcrypt.hash(plainPassword, 12);
    });

    it('should return true for correct password', async () => {
      const isValid = await device.validatePassword('test-password-123');
      expect(isValid).toBe(true);
    });

    it('should return false for incorrect password', async () => {
      const isValid = await device.validatePassword('wrong-password');
      expect(isValid).toBe(false);
    });

    it('should return false for empty password', async () => {
      const isValid = await device.validatePassword('');
      expect(isValid).toBe(false);
    });
  });

  describe('omit sensitive fields', () => {
    it('should exclude passwordHash and password from JSON output', () => {
      device.password = 'plain-password';

      const plain = instanceToPlain(device);

      expect(plain).not.toHaveProperty('passwordHash');
      expect(plain).not.toHaveProperty('password');
      expect(plain).toHaveProperty('id', device.id);
      expect(plain).toHaveProperty('deviceName', device.deviceName);
      expect(plain).toHaveProperty('username', device.username);
      expect(plain).toHaveProperty('isActive', device.isActive);
      expect(plain).toHaveProperty('createdAt');
      expect(plain).toHaveProperty('updatedAt');
    });
  });
});