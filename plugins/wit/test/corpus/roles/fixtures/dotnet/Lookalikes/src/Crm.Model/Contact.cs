using System.CodeDom.Compiler;
using Microsoft.Xrm.Sdk;
using Microsoft.Xrm.Sdk.Client;

namespace Crm.Model;

[EntityLogicalName("contact")]
public partial class Contact : Entity
{
    public const string EntityLogicalName = "contact";

    public Contact() : base(EntityLogicalName) { }
}
