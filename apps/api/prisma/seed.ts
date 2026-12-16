import {
  CustomerStatus,
  PrismaClient,
  TenantStatus,
  UserRole,
  UserStatus,
} from '@prisma/client';
import { hash } from 'bcryptjs';

const prisma = new PrismaClient();

async function main() {
  const slug = process.env.SEED_TENANT_SLUG ?? 'demo-store';
  const name = process.env.SEED_TENANT_NAME ?? '演示商户';
  const email = (process.env.SEED_ADMIN_EMAIL ?? 'admin@example.com')
    .trim()
    .toLowerCase();
  const password = process.env.SEED_ADMIN_PASSWORD;

  if (!password || password.length < 12) {
    throw new Error(
      'Set SEED_ADMIN_PASSWORD to a unique password with at least 12 characters.',
    );
  }
  if (Buffer.byteLength(password, 'utf8') > 72) {
    throw new Error('SEED_ADMIN_PASSWORD must not exceed 72 UTF-8 bytes.');
  }

  const tenant = await prisma.tenant.upsert({
    where: { slug },
    create: { slug, name, status: TenantStatus.ACTIVE },
    update: { name, status: TenantStatus.ACTIVE },
  });

  const passwordHash = await hash(password, 12);
  const user = await prisma.user.upsert({
    where: {
      tenantId_email: {
        tenantId: tenant.id,
        email,
      },
    },
    create: {
      tenantId: tenant.id,
      email,
      passwordHash,
      role: UserRole.ADMIN,
      status: UserStatus.ACTIVE,
    },
    update: {
      passwordHash,
      role: UserRole.ADMIN,
      status: UserStatus.ACTIVE,
    },
  });

  const customerPassword = process.env.SEED_CUSTOMER_PASSWORD;
  if (customerPassword) {
    if (customerPassword.length < 12) {
      throw new Error(
        'SEED_CUSTOMER_PASSWORD must contain at least 12 characters.',
      );
    }
    if (Buffer.byteLength(customerPassword, 'utf8') > 72) {
      throw new Error('SEED_CUSTOMER_PASSWORD must not exceed 72 UTF-8 bytes.');
    }

    const phone = process.env.SEED_CUSTOMER_PHONE ?? '+15555550100';
    const customerPasswordHash = await hash(customerPassword, 12);
    const customer = await prisma.customer.upsert({
      where: {
        tenantId_phone: {
          tenantId: tenant.id,
          phone,
        },
      },
      create: {
        tenantId: tenant.id,
        name: process.env.SEED_CUSTOMER_NAME ?? '演示消费者',
        phone,
        passwordHash: customerPasswordHash,
      },
      update: {
        name: process.env.SEED_CUSTOMER_NAME ?? '演示消费者',
        passwordHash: customerPasswordHash,
        status: CustomerStatus.ACTIVE,
      },
    });
    console.log(`Seeded customer ${customer.name} (${customer.phone})`);
  }

  console.log(`Seeded tenant ${tenant.name} (${tenant.id})`);
  console.log(`Seeded administrator ${user.email}`);

  const agentPassword = process.env.SEED_AGENT_PASSWORD;
  if (agentPassword) {
    if (agentPassword.length < 12) {
      throw new Error('SEED_AGENT_PASSWORD must contain at least 12 characters.');
    }
    if (Buffer.byteLength(agentPassword, 'utf8') > 72) {
      throw new Error('SEED_AGENT_PASSWORD must not exceed 72 UTF-8 bytes.');
    }
    const agentEmail = (process.env.SEED_AGENT_EMAIL ?? 'agent@example.com')
      .trim()
      .toLowerCase();
    const agentPasswordHash = await hash(agentPassword, 12);
    const agent = await prisma.user.upsert({
      where: {
        tenantId_email: {
          tenantId: tenant.id,
          email: agentEmail,
        },
      },
      create: {
        tenantId: tenant.id,
        email: agentEmail,
        passwordHash: agentPasswordHash,
        role: UserRole.AGENT,
        status: UserStatus.ACTIVE,
      },
      update: {
        passwordHash: agentPasswordHash,
        role: UserRole.AGENT,
        status: UserStatus.ACTIVE,
      },
    });
    console.log(`Seeded support agent ${agent.email}`);
  }
}

main()
  .catch((error: unknown) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
