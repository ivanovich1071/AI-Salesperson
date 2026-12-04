import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { adminUser } from "@/lib/adminAuth";
import { LabSolutionPatch } from "@/lib/lab/schema";
import { fromRow, revalidateLabPages } from "@/lib/lab/solutions";
import { removeUploadedPhoto } from "@/lib/lab/uploads";
import { notFound, unauthorized, validationError } from "@/lib/lab/api";

export const runtime = "nodejs";

/**
 * PATCH /api/admin/solutions/:id — правка карточки.
 * Можно прислать только часть полей (например, `{ isPublished: false }` для скрытия).
 */
export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const user = await adminUser();
  if (!user) return unauthorized();
  const { id } = await params;

  const current = await prisma.labSolution.findUnique({ where: { id } });
  if (!current) return notFound();

  let input;
  try {
    input = LabSolutionPatch.parse(await req.json());
  } catch (e) {
    return validationError(e);
  }

  const { abilities, tags, ...rest } = input;
  const row = await prisma.labSolution.update({
    where: { id },
    data: {
      ...rest,
      ...(abilities ? { abilities: JSON.stringify(abilities) } : {}),
      ...(tags ? { tags: JSON.stringify(tags) } : {}),
      updatedBy: user,
    },
  });

  // Заменили или убрали загруженное фото — старый файл больше никому не нужен
  if (input.photo !== undefined && current.photo && current.photo !== row.photo) {
    await removeUploadedPhoto(current.photo);
  }

  revalidateLabPages();
  return NextResponse.json({ solution: fromRow(row) });
}

/** DELETE /api/admin/solutions/:id — удалить карточку вместе с загруженным фото */
export async function DELETE(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  if (!(await adminUser())) return unauthorized();
  const { id } = await params;
  const current = await prisma.labSolution.findUnique({ where: { id } });
  if (!current) return notFound();

  await prisma.labSolution.delete({ where: { id } });
  if (current.photo) await removeUploadedPhoto(current.photo);

  revalidateLabPages();
  return NextResponse.json({ ok: true });
}
