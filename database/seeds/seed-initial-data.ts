import { DataSource } from 'typeorm';
import { Device } from '../../src/modules/device/entities/device.entity';

export const seedInitialData = async (dataSource: DataSource): Promise<void> => {
  const deviceRepository = dataSource.getRepository(Device);

  const existing = await deviceRepository.findOne({ where: { username: 'demo-device' } });
  if (existing) {
    return;
  }

  const demoDevice = deviceRepository.create({
    deviceName: 'demo-device',
    username: 'demo-device',
    password: 'demo-secret',
    isActive: true,
  });

  await deviceRepository.save(demoDevice);
};
