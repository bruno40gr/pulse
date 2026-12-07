'use client'

import { useState } from 'react'
import { Plus, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { Checkbox, CheckboxInput } from '@/components/ui/Checkbox'
import { EmptyState } from '@/components/ui/EmptyState'
import { FieldGrid } from '@/components/ui/FieldGrid'
import { Input } from '@/components/ui/Input'
import { Modal, ModalBody, ModalFooter, ModalHeader } from '@/components/ui/Modal'
import { ResponsiveDataTable } from '@/components/ui/DataGridTable'
import type { SetupRecord, SetupRoom } from './setup-content'
import styles from './school-setup.module.css'

/** Visible ticks, not a dropdown: a room that starts as "All services" used to look like nothing was
 * selected, so every click felt like it did nothing. */
function ServiceChoices({ services, value, onChange, legend = 'Services this room can accommodate' }: {
  services: SetupRecord[]
  value: { allServices?: boolean; serviceIds: string[] }
  onChange: (value: { allServices: boolean; serviceIds: string[] }) => void
  legend?: string
}) {
  const all = Boolean(value.allServices)
  const toggle = (id: string, checked: boolean) => {
    const base = all ? services.map(service => service.id) : value.serviceIds
    const next = checked ? [...new Set([...base, id])] : base.filter(item => item !== id)
    onChange({ allServices: false, serviceIds: next })
  }
  return <div>
    <span className={styles.choiceLabel}>{legend}</span>
    <div className={styles.choiceGrid}>
      <Checkbox compact label="All services" checked={all} onChange={event => onChange({ allServices: event.target.checked, serviceIds: [] })} />
      {services.map(service => <Checkbox key={service.id} compact label={service.values.name} checked={all || value.serviceIds.includes(service.id)} onChange={event => toggle(service.id, event.target.checked)} />)}
    </div>
  </div>
}

type BulkChanges = { capacity?: string; serviceIds?: string[]; allServices?: boolean }

/** Rooms get their own surface: a table for the whole location, a panel for one room. The location
 * form keeps the address, so a twelve-room location stays readable. */
export default function RoomsEditor({ rooms, services, onChange }: { rooms: SetupRoom[]; services: SetupRecord[]; onChange: (rooms: SetupRoom[]) => void }) {
  const [selected, setSelected] = useState<string[]>([])
  const [openId, setOpenId] = useState<string | null>(null)
  const [bulkOpen, setBulkOpen] = useState(false)
  const [bulk, setBulk] = useState<BulkChanges>({})
  const open = rooms.find(room => room.id === openId) || null
  const serviceNames = (room: SetupRoom) => room.allServices ? 'All services' : room.serviceIds.map(id => services.find(service => service.id === id)?.values.name).filter(Boolean).join(', ') || 'None'
  const selectedRooms = rooms.filter(room => selected.includes(room.id))
  const patch = (id: string, value: Partial<SetupRoom>) => onChange(rooms.map(room => room.id === id ? { ...room, ...value } : room))
  const toggle = (id: string) => setSelected(current => current.includes(id) ? current.filter(item => item !== id) : [...current, id])
  const allSelected = rooms.length > 0 && selected.length === rooms.length
  const applyBulk = () => {
    onChange(rooms.map(room => selected.includes(room.id) ? { ...room, ...(bulk.capacity ? { capacity: bulk.capacity } : {}), ...(bulk.serviceIds ? { serviceIds: bulk.serviceIds, allServices: bulk.allServices } : {}) } : room))
    setSelected([]); setBulk({}); setBulkOpen(false)
  }

  return <section aria-label="Rooms">
    <div className={styles.roomsHeader}>
      <h2>Rooms · {rooms.length}</h2>
      <div className={styles.roomsActions}>
        {selected.length > 0 && <span role="status">{selected.length} selected</span>}
        <Button type="button" variant="secondary" disabled={!selected.length} onClick={() => { setBulk({}); setBulkOpen(true) }}>Apply changes</Button>
        <Button type="button" onClick={() => onChange([...rooms, { id: crypto.randomUUID(), name: '', capacity: '1', serviceIds: [], allServices: true }])}><Plus size={16} aria-hidden="true" />Add room</Button>      </div>
    </div>

    {!rooms.length
      ? <EmptyState variant="panel" density="compact" title="No rooms yet" description="Add a room and set its capacity and available services." />
      : <ResponsiveDataTable
          ariaLabel="Rooms"
          rows={rooms}
          getRowKey={room => room.id}
          minDesktopWidth={700}
          onRowClick={room => setOpenId(room.id)}
          emptyContent={<EmptyState variant="panel" density="compact" title="No rooms yet" description="Add a room and set its capacity and available services." />}
          columns={[
            { id: 'select', header: <CheckboxInput aria-label={allSelected ? 'Deselect all rooms' : 'Select all rooms'} checked={allSelected} onChange={() => setSelected(allSelected ? [] : rooms.map(room => room.id))} />, width: '48px', render: room => <CheckboxInput aria-label={`Select ${room.name || 'unnamed room'}`} checked={selected.includes(room.id)} onChange={() => toggle(room.id)} onClick={event => event.stopPropagation()} /> },
            { id: 'name', header: 'Room', width: '1.4fr', render: room => <button type="button" className={styles.rowLink} onClick={() => setOpenId(room.id)}>{room.name || 'Unnamed room'}</button> },
            { id: 'capacity', header: 'Capacity', width: '0.7fr', render: room => room.capacity },
            { id: 'services', header: 'Services', width: '2fr', render: room => serviceNames(room) },
            { id: 'link', header: 'Online link', width: '0.8fr', render: room => room.conferenceUrl ? 'Set' : '—' },
          ]}
        />}

    {open && <Modal isOpen size="md" layout="content" ariaLabel={`Edit room ${open.name || 'unnamed room'}`} onClose={() => setOpenId(null)}>
      <ModalHeader title={`Room · ${open.name || 'Unnamed room'}`} onClose={() => setOpenId(null)} />
      <ModalBody><FieldGrid columns={1}>
        <Input label="Room name" required value={open.name} onChange={event => patch(open.id, { name: event.target.value })} />
        <Input label="Capacity" type="number" min={1} step={1} required value={open.capacity} onChange={event => patch(open.id, { capacity: event.target.value })} />
        <Input label="Online lesson link" type="url" hint="Optional conference URL for lessons in this room." value={open.conferenceUrl || ''} onChange={event => patch(open.id, { conferenceUrl: event.target.value })} />
        <ServiceChoices services={services} value={open} onChange={value => patch(open.id, value)} />
      </FieldGrid></ModalBody>
      <ModalFooter>
        <Button type="button" variant="ghost" onClick={() => { onChange(rooms.filter(room => room.id !== open.id)); setOpenId(null) }}><Trash2 size={16} aria-hidden="true" />Remove room</Button>
        <Button type="button" onClick={() => setOpenId(null)}>Done</Button>
      </ModalFooter>
    </Modal>}

    {bulkOpen && <Modal isOpen size="sm" layout="content" ariaLabel="Apply changes to selected rooms" onClose={() => setBulkOpen(false)}>
      <ModalHeader title={`Apply to ${selectedRooms.length} room${selectedRooms.length === 1 ? '' : 's'}`} onClose={() => setBulkOpen(false)} />
      <ModalBody><FieldGrid columns={1}>
        <Input label="Capacity" type="number" min={1} step={1} value={bulk.capacity || ''} hint="Leave empty to keep each room's capacity." onChange={event => setBulk(current => ({ ...current, capacity: event.target.value }))} />
        <ServiceChoices legend="Services" services={services} value={{ allServices: bulk.allServices, serviceIds: bulk.serviceIds || [] }} onChange={value => setBulk(current => ({ ...current, serviceIds: value.serviceIds, allServices: value.allServices }))} />
      </FieldGrid></ModalBody>
      <ModalFooter>
        <Button type="button" variant="secondary" onClick={() => setBulkOpen(false)}>Cancel</Button>
        <Button type="button" onClick={applyBulk}>Apply changes</Button>
      </ModalFooter>
    </Modal>}
  </section>
}
