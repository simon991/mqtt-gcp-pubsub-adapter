import { Device } from './device.entity';
import * as bcrypt from 'bcryptjs';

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

  describe('toJSON', () => {
    it('should exclude passwordHash and password from JSON output', () => {
      device.password = 'plain-password';
      
      const json = device.toJSON();

      expect(json).not.toHaveProperty('passwordHash');
      expect(json).not.toHaveProperty('password');
      expect(json).toHaveProperty('id');
      expect(json).toHaveProperty('deviceName');
      expect(json).toHaveProperty('username');
      expect(json).toHaveProperty('isActive');
      expect(json).toHaveProperty('createdAt');
      expect(json).toHaveProperty('updatedAt');
    });
  });
});