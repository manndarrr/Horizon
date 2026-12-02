export async function POST() {
  return Response.json(
    {
      error:
        "Transfers are disabled. An authorised payment provider has not been configured.",
    },
    { status: 501 }
  );
}