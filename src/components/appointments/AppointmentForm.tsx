'use client';

import { useState, useEffect } from 'react';
import Link from 'next/link';
import { useForm, Controller } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { appointmentFormSchema, AppointmentFormData } from '../../lib/validations/appointments';
import { useAvailability } from '../../hooks/useCalendar';
import { Button } from '../ui/button';
import { Calendar } from '../ui/calendar';
import { Card, CardContent, CardHeader, CardTitle } from '../ui/card';
import { Loader2, Clock, AlertCircle, CheckCircle, Calendar as CalendarIcon } from 'lucide-react';
import { format } from 'date-fns';
import { formatInTimeZone } from 'date-fns-tz';
import { es } from 'date-fns/locale';
import { cn } from '../../lib/utils';
import LocationSelector from '@/components/locations/LocationSelector';
import { POSITION_LABELS_ES, StaffPositionType } from '@/lib/staff-positions';
import { mapSpeciesToSpanish } from '@/lib/utils/pet-enum-mapping';
import { clinicPickerDate } from '@/lib/clinic-timezone';

interface Customer {
  id: string;
  name: string;
  email?: string;
  phone?: string;
}

interface Pet {
  id: string;
  name: string;
  species: string;
  breed?: string;
  customerId: string;
}

interface Staff {
  id: string;
  name: string;
  position: string;
}

interface AppointmentFormProps {
  customers: Customer[];
  pets: Pet[];
  staff: Staff[];
  initialData?: Partial<AppointmentFormData>;
  appointmentId?: string; // For edit mode - excludes this appointment from availability check
  initialLocationId?: string | null; // For edit mode - the appointment's stored location
  onSubmit: (data: AppointmentFormData) => Promise<void>;
  onCancel: () => void;
  loading?: boolean;
  className?: string;
  /** Clinic IANA timezone: a prefilled instant opens on its clinic day */
  timeZone?: string;
}

export function AppointmentForm({
  customers,
  pets,
  staff,
  initialData,
  appointmentId,
  initialLocationId,
  onSubmit,
  onCancel,
  loading = false,
  className,
  timeZone,
}: AppointmentFormProps) {
  const [selectedDate, setSelectedDate] = useState<Date | undefined>(() => {
    const initial = initialData?.dateTime ? new Date(initialData.dateTime) : new Date();
    // The picker works in browser-local dates; open it on the clinic's day
    return timeZone ? clinicPickerDate(initial, timeZone) : initial;
  });
  const [selectedCustomer, setSelectedCustomer] = useState<string>(
    initialData?.customerId || ''
  );
  const isEditing = Boolean(appointmentId);
  // Editing keeps the stored location (or none); only new appointments
  // default to the primary location.
  const [locationId, setLocationId] = useState<string>(initialLocationId ?? '');
  const [availablePets, setAvailablePets] = useState<Pet[]>([]);
  // Store the selected time slot string for comparison (matches API format)
  const [selectedTimeSlot, setSelectedTimeSlot] = useState<string | null>(
    isEditing && initialData?.dateTime ? new Date(initialData.dateTime).toISOString() : null
  );
  // A time counts as chosen only when the user picked a slot, or when editing
  // an existing appointment (its stored time). Never default to "now".
  const [timeChosen, setTimeChosen] = useState<boolean>(
    Boolean(appointmentId && initialData?.dateTime)
  );

  const { checkAvailability, availability, loading: availabilityLoading } = useAvailability();
  
  const {
    control,
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
    watch,
    setValue,
    reset,
  } = useForm({
    resolver: zodResolver(appointmentFormSchema),
    defaultValues: {
      customerId: initialData?.customerId || '',
      petId: initialData?.petId || '',
      dateTime: initialData?.dateTime,
      duration: initialData?.duration || 30,
      reason: initialData?.reason || '',
      notes: initialData?.notes || '',
      staffId: initialData?.staffId || '',
      status: initialData?.status || 'SCHEDULED',
      priority: 'medium',
    },
  });

  const watchedDuration = watch('duration');
  const watchedStaffId = watch('staffId');
  const watchedDateTime = watch('dateTime');

  // Slot labels come from the API in clinic time; format the chosen instant
  // in the same zone so the summary matches the button the user clicked.
  const clinicTimeZone =
    availability?.timeZone ?? timeZone ?? Intl.DateTimeFormat().resolvedOptions().timeZone;
  const chosenDateTime = timeChosen && watchedDateTime ? new Date(watchedDateTime) : null;
  const isPastDateTime = chosenDateTime !== null && chosenDateTime.getTime() < Date.now();

  // A time prefilled from the calendar (no appointmentId) counts as chosen
  // only if it matches an available slot; a month-view click lands on
  // midnight and must not be saved as-is.
  const prefilledTime = initialData?.dateTime ? new Date(initialData.dateTime).getTime() : null;
  useEffect(() => {
    if (timeChosen || prefilledTime === null || !availability) return;
    const match = availability.availableSlots.find(
      (slot) => new Date(slot.dateTime).getTime() === prefilledTime
    );
    if (match) {
      setValue('dateTime', new Date(match.dateTime));
      setSelectedTimeSlot(match.dateTime);
      setTimeChosen(true);
    }
  }, [availability, prefilledTime, timeChosen, setValue]);

  // Filtrar mascotas por cliente seleccionado
  useEffect(() => {
    if (selectedCustomer) {
      const customerPets = pets.filter(pet => pet.customerId === selectedCustomer);
      setAvailablePets(customerPets);
      
      // Si solo hay una mascota, seleccionarla automáticamente
      if (customerPets.length === 1) {
        setValue('petId', customerPets[0].id);
      }
    } else {
      setAvailablePets([]);
    }
  }, [selectedCustomer, pets, setValue]);

  // Verificar disponibilidad cuando cambia la fecha
  useEffect(() => {
    if (selectedDate) {
      const dateString = format(selectedDate, 'yyyy-MM-dd');
      // Pass appointmentId to exclude current appointment when editing
      checkAvailability(dateString, watchedDuration, watchedStaffId, appointmentId)
        .catch(() => {
          // Handle availability check errors silently
        });
    }
  }, [selectedDate, watchedDuration, watchedStaffId, appointmentId, checkAvailability]);

  const handleDateSelect = (date: Date | undefined) => {
    setSelectedDate(date);
    // Clear the chosen time when the date changes (slots will be different)
    setSelectedTimeSlot(null);
    setTimeChosen(false);
  };

  const handleTimeSlotSelect = (dateTime: string) => {
    // dateTime is an absolute ISO instant from the API: parse it as-is, never
    // rebuild it from local date parts.
    setValue('dateTime', new Date(dateTime), { shouldValidate: true });
    // Store the original slot string for comparison (avoids ISO format mismatch)
    setSelectedTimeSlot(dateTime);
    setTimeChosen(true);
    // Note: Don't update selectedDate here - it would trigger another availability check
    // The date is already selected, we just need to store the full datetime in the form
  };

  const handleFormSubmit = async (data: Parameters<typeof onSubmit>[0]) => {
    // Include locationId in the submission data
    // Let the parent component (AppointmentModal) handle toasts to avoid duplicates
    await onSubmit({ ...data, locationId: locationId || null } as Parameters<typeof onSubmit>[0] & { locationId: string | null });
    reset();
    setLocationId('');
    setSelectedTimeSlot(null);
    setTimeChosen(false);
  };

  // Slots of today that already went by are not "occupied"
  const pastSlotCount = availability?.pastCount ?? 0;
  const dayIsOver = pastSlotCount > 0 && availability?.occupiedCount === 0;

  // Derived from the props, not from availablePets, which lags one render behind
  const customerHasNoPets =
    !!selectedCustomer && !pets.some((pet) => pet.customerId === selectedCustomer);

  const handleCustomerChange = (customerId: string) => {
    setSelectedCustomer(customerId);
    setValue('customerId', customerId);
    setValue('petId', ''); // Reset pet selection
  };

  return (
    <form onSubmit={handleSubmit(handleFormSubmit)} className={cn("space-y-6 p-6", className)}>
      {/* Customer Selection */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="space-y-2">
          <label className="form-label" htmlFor="customerId">Cliente *</label>
          <Controller
            name="customerId"
            control={control}
            render={({ field }) => (
              <select
                {...field}
                className="form-select"
                data-testid="appointment-customer-select"
                onChange={(e) => {
                  field.onChange(e.target.value);
                  handleCustomerChange(e.target.value);
                }}
              >
                <option value="">Seleccionar cliente</option>
                {customers.map((customer) => (
                  <option key={customer.id} value={customer.id}>
                    {customer.name} {customer.phone && `- ${customer.phone}`}
                  </option>
                ))}
              </select>
            )}
          />
          {errors.customerId && (
            <p className="text-sm text-red-500">{errors.customerId.message}</p>
          )}
        </div>

        <div className="space-y-2">
          <label className="form-label" htmlFor="petId">Mascota *</label>
          <Controller
            name="petId"  
            control={control}
            render={({ field }) => (
              <select
                {...field}
                className="form-select"
                data-testid="appointment-pet-select"
                disabled={!selectedCustomer}
              >
                <option value="">
                  {!selectedCustomer
                    ? "Primero selecciona un cliente"
                    : customerHasNoPets
                      ? "Sin mascotas registradas"
                      : "Seleccionar mascota"}
                </option>
                {availablePets.map((pet) => (
                  <option key={pet.id} value={pet.id}>
                    {pet.name} - {mapSpeciesToSpanish(pet.species)} {pet.breed && `(${pet.breed})`}
                  </option>
                ))}
              </select>
            )}
          />
          {customerHasNoPets && (
            <p className="text-sm text-amber-700 dark:text-amber-300" data-testid="appointment-no-pets-hint">
              Este cliente aún no tiene mascotas registradas.{' '}
              <Link
                href={`/dashboard/pets/new?customerId=${selectedCustomer}`}
                className="font-medium underline"
              >
                Registrar mascota
              </Link>
            </p>
          )}
          {errors.petId && (
            <p className="text-sm text-red-500">{errors.petId.message}</p>
          )}
        </div>
      </div>

      {/* Selected DateTime Display - Moved to top for better visibility */}
      {chosenDateTime && (
        <Card className="bg-green-50 dark:bg-green-900/20 border-green-200 dark:border-green-700">
          <CardContent className="pt-4">
            <div className="flex items-center gap-2">
              <CheckCircle className="h-5 w-5 text-green-600 dark:text-green-400" />
              <div>
                <p className="font-medium text-green-800 dark:text-green-200">
                  Fecha y hora seleccionada:
                </p>
                <p
                  className="text-sm text-green-700 dark:text-green-300"
                  data-testid="selected-datetime-label"
                >
                  {formatInTimeZone(chosenDateTime, clinicTimeZone, "PPP 'a las' HH:mm", { locale: es })}
                </p>
              </div>
            </div>
          </CardContent>
        </Card>
      )}

      {isPastDateTime && (
        <div
          className="flex items-start gap-2 rounded-md border border-amber-200 dark:border-amber-700 bg-amber-50 dark:bg-amber-900/20 p-3"
          data-testid="past-datetime-warning"
          role="status"
        >
          <AlertCircle className="h-5 w-5 flex-shrink-0 text-amber-600 dark:text-amber-400" />
          <p className="text-sm text-amber-800 dark:text-amber-200">
            Esta fecha y hora ya pasaron. Puedes guardarla si estás registrando una consulta que ya ocurrió.
          </p>
        </div>
      )}

      {/* Date and Time Selection */}
      <div className="appointment-form-grid grid grid-cols-1 xl:grid-cols-5 gap-4">
        {/* Calendar - Responsive sizing */}
        <div className="calendar-section xl:col-span-2">
          <Card className="h-full">
            <CardHeader className="pb-3">
                             <CardTitle className="text-lg flex items-center gap-2">
                 <CalendarIcon className="h-5 w-5" />
                 Seleccionar Fecha
               </CardTitle>
            </CardHeader>
            <CardContent className="p-3">
              <div className="flex justify-center">
                <Calendar
                  mode="single"
                  selected={selectedDate}
                  onSelect={handleDateSelect}
                  disabled={{ before: new Date() }}
                  locale={es}
                  className="appointment-calendar w-full max-w-sm"
                  showOutsideDays={true}
                  fixedWeeks={true}
                />
              </div>
            </CardContent>
          </Card>
        </div>

        {/* Time Slots - Now takes more space */}
        <div className="time-slots-section xl:col-span-3">
          <Card className="h-full">
            <CardHeader className="pb-3">
              <CardTitle className="text-lg flex items-center gap-2">
                <Clock className="h-5 w-5" />
                Horarios Disponibles
                {availabilityLoading && <Loader2 className="h-4 w-4 animate-spin ml-2" />}
              </CardTitle>
              {selectedDate && (
                <p className="text-sm text-gray-500 dark:text-gray-400">
                  {format(selectedDate, "EEEE, d 'de' MMMM 'de' yyyy", { locale: es })}
                </p>
              )}
            </CardHeader>
            <CardContent className="p-3">
              {!selectedDate ? (
                <div className="flex items-center justify-center py-8 text-center">
                  <div>
                    <Calendar className="h-12 w-12 text-gray-400 dark:text-gray-500 mx-auto mb-3" />
                    <p className="text-sm text-gray-500 dark:text-gray-400">Selecciona una fecha para ver los horarios disponibles</p>
                  </div>
                </div>
              ) : availabilityLoading ? (
                <div className="flex items-center justify-center py-8">
                  <Loader2 className="h-6 w-6 animate-spin" />
                </div>
              ) : availability && availability.availableSlots.length > 0 ? (
                <div className="time-slots-container space-y-4 max-h-[500px] overflow-y-auto">
                  {/* Morning slots */}
                  {availability.availableSlots.filter(slot => slot.period === 'morning').length > 0 && (
                    <div className="space-y-3">
                      <div className="flex items-center gap-2">
                        <div className="text-sm font-semibold text-gray-700 dark:text-gray-300 flex items-center gap-1">
                          🌅 Mañana
                        </div>
                        <div className="text-xs text-gray-500 dark:text-gray-400 bg-gray-100 dark:bg-gray-700 px-2 py-1 rounded-full">
                          {availability.availableSlots.filter(slot => slot.period === 'morning').length} disponibles
                        </div>
                      </div>
                      <div className="time-slots-grid grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-3 gap-2">
                        {availability.availableSlots
                          .filter(slot => slot.period === 'morning')
                          .map((slot) => (
                          <Button
                            key={slot.dateTime}
                            type="button"
                            variant={selectedTimeSlot === slot.dateTime ? 'default' : 'outline'}
                            size="sm"
                            onClick={() => handleTimeSlotSelect(slot.dateTime)}
                            className="time-slot-button h-9 text-xs font-medium hover:bg-primary hover:text-primary-foreground transition-all duration-200 hover:scale-[1.02] border-gray-200 hover:border-primary"
                          >
                            {slot.time}
                          </Button>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Afternoon slots */}
                  {availability.availableSlots.filter(slot => slot.period === 'afternoon').length > 0 && (
                    <div className="space-y-3">
                      <div className="flex items-center gap-2">
                        <div className="text-sm font-semibold text-gray-700 dark:text-gray-300 flex items-center gap-1">
                          🌆 Tarde
                        </div>
                        <div className="text-xs text-gray-500 dark:text-gray-400 bg-gray-100 dark:bg-gray-700 px-2 py-1 rounded-full">
                          {availability.availableSlots.filter(slot => slot.period === 'afternoon').length} disponibles
                        </div>
                      </div>
                      <div className="time-slots-grid grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-3 gap-2">
                        {availability.availableSlots
                          .filter(slot => slot.period === 'afternoon')
                          .map((slot) => (
                          <Button
                            key={slot.dateTime}
                            type="button"
                            variant={selectedTimeSlot === slot.dateTime ? 'default' : 'outline'}
                            size="sm"
                            onClick={() => handleTimeSlotSelect(slot.dateTime)}
                            className="time-slot-button h-9 text-xs font-medium hover:bg-primary hover:text-primary-foreground transition-all duration-200 hover:scale-[1.02] border-gray-200 hover:border-primary"
                          >
                            {slot.time}
                          </Button>
                        ))}
                      </div>
                    </div>
                  )}
                  
                  {/* Summary stats */}
                  <div className="text-xs text-gray-500 dark:text-gray-400 pt-3 border-t border-gray-100 dark:border-gray-700 bg-gray-50 dark:bg-gray-800 -mx-3 px-3 py-2 rounded-b-lg">
                    <div className="flex items-center justify-between">
                      <span>📅 {availability.availableCount} espacios disponibles</span>
                      <span className="text-gray-400 dark:text-gray-500">de {availability.totalSlots} total</span>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="text-center py-8 px-4">
                  <AlertCircle className="h-12 w-12 text-amber-500 mx-auto mb-3" />
                  <p className="text-sm text-gray-600 dark:text-gray-300 mb-2">
                    {dayIsOver ? 'Los horarios de hoy ya pasaron' : 'No hay horarios disponibles para esta fecha'}
                  </p>
                  <p className="text-xs text-gray-500 dark:text-gray-400">
                    {dayIsOver
                      ? 'Selecciona otra fecha para agendar la cita'
                      : 'Intenta seleccionar otra fecha o revisa la configuración de horarios'}
                  </p>
                  {availability && (
                    <div className="mt-3 text-xs text-gray-400 dark:text-gray-500">
                      <p>• Horarios configurados: {availability.totalSlots} espacios</p>
                      <p>• Ocupados: {availability.occupiedCount}</p>
                      {pastSlotCount > 0 && <p>• Ya pasaron: {pastSlotCount}</p>}
                    </div>
                  )}
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      </div>

      {/* Appointment Details */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="space-y-2">
          <label className="form-label" htmlFor="duration">Duración (minutos) *</label>
          <input
            type="number"
            min={15}
            max={300}
            step={5}
            className="form-input"
            data-testid="appointment-duration-input"
            {...register('duration', { valueAsNumber: true })}
          />
          {errors.duration && (
            <p className="text-sm text-red-500">{errors.duration.message}</p>
          )}
        </div>

        <div className="space-y-2">
          <label className="form-label" htmlFor="staffId">Veterinario</label>
          <Controller
            name="staffId"
            control={control}
            render={({ field }) => (
              <select
                {...field}
                className="form-select"
                data-testid="appointment-staff-select"
                value={field.value || ''}
              >
                <option value="">Seleccionar veterinario (opcional)</option>
                {staff.map((member) => (
                  <option key={member.id} value={member.id}>
                    {member.name} - {POSITION_LABELS_ES[member.position as StaffPositionType] || member.position}
                  </option>
                ))}
              </select>
            )}
          />
        </div>
      </div>

      <div>
        <LocationSelector
          value={locationId}
          onChange={setLocationId}
          defaultToPrimary={!isEditing}
        />
      </div>

      <div className="space-y-2">
        <label className="form-label" htmlFor="reason">Motivo de la cita *</label>
        <input
          type="text"
          className="form-input"
          data-testid="appointment-reason-input"
          placeholder="Ej: Consulta general, vacunación, revisión..."
          {...register('reason')}
        />
        {errors.reason && (
          <p className="text-sm text-red-500">{errors.reason.message}</p>
        )}
      </div>

      <div className="space-y-2">
        <label className="form-label" htmlFor="notes">Notas adicionales</label>
        <textarea
          className="form-input"
          data-testid="appointment-notes-input"
          placeholder="Información adicional sobre la cita..."
          rows={3}
          {...register('notes')}
        />
        {errors.notes && (
          <p className="text-sm text-red-500">{errors.notes.message}</p>
        )}
      </div>

      {/* Form Actions */}
      <div className="flex flex-wrap items-center justify-end gap-4 pt-4 border-t border-gray-200 dark:border-gray-700">
        {!timeChosen && (
          <p className="mr-auto text-sm text-gray-500 dark:text-gray-400" data-testid="choose-slot-hint">
            Selecciona un horario para continuar
          </p>
        )}
        <Button
          type="button"
          variant="outline"
          onClick={onCancel}
          disabled={isSubmitting || loading}
          data-testid="cancel-appointment-button"
        >
          Cancelar
        </Button>
        <Button
          type="submit"
          disabled={isSubmitting || loading || !timeChosen}
          data-testid="submit-appointment-button"
        >
          {(isSubmitting || loading) && <Loader2 className="h-4 w-4 animate-spin mr-2" />}
          {isEditing ? 'Actualizar Cita' : 'Crear Cita'}
        </Button>
      </div>
    </form>
  );
}