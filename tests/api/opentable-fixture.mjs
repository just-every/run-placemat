export function openTableFiles(service,floor){
 const date=service.startAt.slice(0,10)
 const guestbook=[
  'Guest ID,First Name,Last Name,Email,Phone,Tags,Notes,Email Opt-In,Visit Count,Restaurant',
  'g-1,Ada,Reed,ada@example.test,+1 415 555 0123,Regular;Window,"Prefers the window, if free",Yes,3,Cedar & Salt',
  'g-2,Morgan,Lin,morgan@example.test,,,Returning guest,No,1,Cedar & Salt',
 ].join('\r\n')
 const header='Confirmation Number,Guest ID,Reservation Date,Reservation Time,Shift,Table Number,Party Size,Reservation Status,Reservation Notes,Restaurant'
 const first=`r-1,g-1,${date},6:00 PM,OT Dinner,Window A,2,Confirmed,Anniversary,Cedar & Salt`
 const second=`r-2,g-2,${date},18:00,OT Dinner,Window B,2,Booked,,Cedar & Salt`
 const cancelled=`r-3,g-2,${date},18:00,OT Dinner,Window B,2,Cancelled,,Cedar & Salt`
 const reservations=[header,first,second,cancelled].join('\n')
 return {guestbook,reservations,date,first,second,services:{[JSON.stringify([date,'OT Dinner'])]:service.id},tables:{'Window A':floor[0].id,'Window B':floor[1].id}}
}
