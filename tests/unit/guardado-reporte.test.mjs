import { test } from 'node:test';
import assert from 'node:assert/strict';
import { crearColaDeGuardado } from '../../src/components/app/guardadoReporte.ts';

test('el borrador pendiente termina antes del envío del reporte', async () => {
  const cola = crearColaDeGuardado();
  const estados = [];
  const guardado = Promise.withResolvers();
  const borrador = cola.encolar(async () => {
    await guardado.promise;
    estados.push('borrador');
  });
  const envio = cola.encolar(async () => estados.push('enviado'));
  await Promise.resolve();
  assert.deepEqual(estados, []);
  guardado.resolve();
  await Promise.all([borrador, envio]);
  assert.deepEqual(estados, ['borrador', 'enviado']);
});

test('un fallo al guardar se informa y permite reintentar', async () => {
  const cola = crearColaDeGuardado();
  const fallido = cola.encolar(async () => { throw new Error('Disco lleno'); });
  const segundo = cola.encolar(async () => 'guardado');
  await assert.rejects(fallido, /Disco lleno/);
  assert.equal(await segundo, 'guardado');
});
